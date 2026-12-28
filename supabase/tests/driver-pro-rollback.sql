-- ExOPITWALL V5: Driver PRO entitlement and private race strategy storage.
-- Apply only after the rollback test passes and the owner approves.
-- No payment integration, team entitlement, or automatic account grant.
BEGIN;

CREATE TABLE public.exo_driver_pro_entitlements (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 granted_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz,
 revoked_at timestamptz,
 source text NOT NULL CHECK(source IN ('complimentary','subscription')),
 CHECK(expires_at IS NULL OR expires_at>granted_at)
);
ALTER TABLE public.exo_driver_pro_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_driver_pro_entitlements FROM PUBLIC,anon,authenticated;

CREATE TABLE public.exo_saved_strategies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 80),
 config jsonb NOT NULL CHECK(jsonb_typeof(config)='object' AND octet_length(config::text)<=16384),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX exo_saved_strategies_owner_idx ON public.exo_saved_strategies(user_id,updated_at DESC,id);
ALTER TABLE public.exo_saved_strategies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_saved_strategies FROM PUBLIC,anon,authenticated;
-- No table policies: only carefully bounded RPCs below. Owner/service access
-- is reserved for trusted server administration; no browser can grant PRO.

CREATE FUNCTION public.exo_my_driver_pro()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT public.exo_member_profiles_allowed() AND EXISTS (
  SELECT 1 FROM public.exo_driver_pro_entitlements e
  WHERE e.user_id=auth.uid() AND e.revoked_at IS NULL
   AND e.granted_at<=now() AND (e.expires_at IS NULL OR e.expires_at>now())
 );
$$;
REVOKE ALL ON FUNCTION public.exo_my_driver_pro() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_my_driver_pro() TO authenticated;

-- Only versioned calculator snapshots. Validate bounded structure and input
-- types independently of the browser; the calculator validates feasibility.
CREATE FUNCTION public.exo_strategy_config_valid(p_config jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE k text; v jsonb; r jsonb; expected text[]:=ARRAY[
 'carClass','car','track','duration','lap','fuel','tank','reserve','formation',
 'stops','refuel','tyres','window','open','close','category','drivers','swaps','max'
];
BEGIN
 IF p_config IS NULL OR jsonb_typeof(p_config) IS DISTINCT FROM 'object'
 OR octet_length(p_config::text)>16384 THEN RETURN false; END IF;
 IF NOT (p_config ?& ARRAY['version','mode','race','preset','fuelMode','custom','manual'])
 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_config) AS x(key)
 WHERE key NOT IN ('version','mode','race','preset','fuelMode','custom','manual'))
 OR p_config->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(p_config->'mode') IS DISTINCT FROM 'string'
 OR p_config->>'mode' NOT IN ('Standard','Advanced')
 OR jsonb_typeof(p_config->'preset') IS DISTINCT FROM 'string'
 OR p_config->>'preset' NOT IN ('Balanced','Long first','Short first','Long final','Custom')
 OR jsonb_typeof(p_config->'fuelMode') IS DISTINCT FROM 'string'
 OR p_config->>'fuelMode' NOT IN ('Automatic','Manual')
 THEN RETURN false; END IF;
 r:=p_config->'race';
 IF jsonb_typeof(r) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF NOT (r ?& expected) OR EXISTS(SELECT 1 FROM jsonb_object_keys(r) AS x(key) WHERE NOT (key=ANY(expected)))
 THEN RETURN false; END IF;
 FOR k,v IN SELECT key,value FROM jsonb_each(r) LOOP
  IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR char_length(v #>> '{}')>128 THEN RETURN false; END IF;
 END LOOP;
 IF r->>'category' NOT IN ('Solo Race','Driver Swap Race')
 OR r->>'formation' NOT IN ('Short','Full')
 OR r->>'reserve' NOT IN ('0','1','2','3')
 OR r->>'refuel' NOT IN ('Yes','No') OR r->>'tyres' NOT IN ('Yes','No') OR r->>'window' NOT IN ('Yes','No')
 OR r->>'stops' !~ '^(0|[1-9]|10)$' OR r->>'lap' !~ '^[0-9]{1,2}:[0-5][0-9]\.[0-9]{3}$'
 THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['duration','fuel','tank','open','close','drivers','swaps','max'] LOOP
  IF (r->>k) !~ '^[0-9]{0,7}(\.[0-9]{1,6})?$' THEN RETURN false; END IF;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['custom','manual'] LOOP
  IF jsonb_typeof(p_config->k) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(p_config->k)>100 THEN RETURN false; END IF;
  FOR v IN SELECT value FROM jsonb_array_elements(p_config->k) LOOP
   IF v='null'::jsonb THEN CONTINUE; END IF;
   IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR (v #>> '{}') !~ '^[0-9]{1,6}$' THEN RETURN false; END IF;
  END LOOP;
 END LOOP;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.exo_strategy_config_valid(jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.exo_list_my_strategies()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Driver PRO access required.' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'config',s.config,
 'createdAt',s.created_at,'updatedAt',s.updated_at) ORDER BY s.updated_at DESC,s.id)
 FROM public.exo_saved_strategies s WHERE s.user_id=auth.uid()),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.exo_list_my_strategies() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_list_my_strategies() TO authenticated;

-- All mutations serialize per account and recheck entitlement and suspension.
-- The expected timestamp prevents overwriting another device's edits.
CREATE FUNCTION public.exo_save_my_strategy(p_id uuid,p_name text,p_config jsonb,p_expected_updated_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); s public.exo_saved_strategies%ROWTYPE; clean_name text:=btrim(p_name);
BEGIN
 IF NOT public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Driver PRO access required.' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Driver PRO access required.' USING ERRCODE='42501'; END IF;
 IF clean_name IS NULL OR char_length(clean_name) NOT BETWEEN 1 AND 80
 OR clean_name ~ '[[:cntrl:]]' OR NOT public.exo_strategy_config_valid(p_config)
 THEN RAISE EXCEPTION 'Invalid saved strategy.'; END IF;
 IF NOT public.exo_no_promotion(clean_name) OR NOT public.exo_json_no_promotion(p_config)
 THEN RAISE EXCEPTION 'No links, advertising or external promotion are allowed on ExOPITWALL.'; END IF;
 IF p_id IS NULL THEN
  IF p_expected_updated_at IS NOT NULL THEN RAISE EXCEPTION 'Invalid saved strategy.'; END IF;
  IF (SELECT count(*) FROM public.exo_saved_strategies WHERE user_id=me)>=100
  THEN RAISE EXCEPTION 'Saved strategy limit reached.'; END IF;
  INSERT INTO public.exo_saved_strategies(user_id,name,config) VALUES(me,clean_name,p_config) RETURNING * INTO s;
 ELSE
  UPDATE public.exo_saved_strategies SET name=clean_name,config=p_config,updated_at=clock_timestamp()
  WHERE id=p_id AND user_id=me AND updated_at=p_expected_updated_at RETURNING * INTO s;
  IF NOT FOUND THEN RAISE EXCEPTION 'Strategy changed or unavailable. Reload saved strategies.'; END IF;
 END IF;
 RETURN jsonb_build_object('id',s.id,'name',s.name,'config',s.config,'createdAt',s.created_at,'updatedAt',s.updated_at);
END $$;
REVOKE ALL ON FUNCTION public.exo_save_my_strategy(uuid,text,jsonb,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_save_my_strategy(uuid,text,jsonb,timestamptz) TO authenticated;

CREATE FUNCTION public.exo_delete_my_strategy(p_id uuid,p_expected_updated_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid();
BEGIN
 IF NOT public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Driver PRO access required.' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Driver PRO access required.' USING ERRCODE='42501'; END IF;
 DELETE FROM public.exo_saved_strategies WHERE id=p_id AND user_id=me AND updated_at=p_expected_updated_at;
 IF NOT FOUND THEN RAISE EXCEPTION 'Strategy changed or unavailable. Reload saved strategies.'; END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.exo_delete_my_strategy(uuid,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_delete_my_strategy(uuid,timestamptz) TO authenticated;

-- Temporary fixtures. The two accounts must already exist, be registered,
-- and have no full suspension. No real auth user or existing content is modified.
DO $$
DECLARE a uuid; b uuid;
BEGIN
 SELECT id INTO a FROM auth.users u WHERE coalesce(to_jsonb(u)->>'is_anonymous','false')='false'
 AND NOT public.driver_is_restricted(id,'full') ORDER BY created_at,id LIMIT 1;
 SELECT id INTO b FROM auth.users u WHERE id<>a AND coalesce(to_jsonb(u)->>'is_anonymous','false')='false'
 AND NOT public.driver_is_restricted(id,'full') ORDER BY created_at,id LIMIT 1;
 IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'Two registered unrestricted test identities are required. No changes committed.'; END IF;
 PERFORM set_config('exo_test.owner',a::text,true);
 PERFORM set_config('exo_test.other',b::text,true);
 INSERT INTO public.exo_driver_pro_entitlements(user_id,source) VALUES(a,'complimentary');
 IF has_table_privilege('authenticated','public.exo_driver_pro_entitlements','INSERT')
 OR has_table_privilege('authenticated','public.exo_saved_strategies','SELECT')
 OR has_table_privilege('authenticated','public.exo_saved_strategies','INSERT')
 OR has_function_privilege('anon','public.exo_my_driver_pro()','EXECUTE')
 OR has_function_privilege('anon','public.exo_list_my_strategies()','EXECUTE')
 THEN RAISE EXCEPTION 'Unexpected client grants'; END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('exo_test.owner'),true);
SELECT set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('exo_test.owner'),'role','authenticated')::text,true);
DO $$
DECLARE cfg jsonb:='{"version":1,"mode":"Advanced","race":{"carClass":"GT3","car":"Ford Mustang GT3","track":"Silverstone","duration":"80","lap":"1:59.000","fuel":"2.7","tank":"120","reserve":"1","formation":"Short","stops":"2","refuel":"Yes","tyres":"Yes","window":"No","open":"10","close":"70","category":"Solo Race","drivers":"2","swaps":"1","max":"0"},"preset":"Balanced","fuelMode":"Automatic","custom":[],"manual":[]}'::jsonb;
 saved jsonb; updated jsonb;
BEGIN
 IF NOT public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Complimentary PRO was not recognised'; END IF;
 saved:=public.exo_save_my_strategy(NULL,'Rollback test strategy',cfg,NULL);
 updated:=public.exo_save_my_strategy((saved->>'id')::uuid,'Renamed test strategy',cfg,(saved->>'updatedAt')::timestamptz);
 IF jsonb_array_length(public.exo_list_my_strategies())<>1 OR updated->>'name'<>'Renamed test strategy' THEN RAISE EXCEPTION 'Owner save/list/rename failed'; END IF;
 BEGIN
  PERFORM public.exo_save_my_strategy(NULL,'discord.gg/test',cfg,NULL);
  RAISE EXCEPTION 'Expected promotion rejection';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'No links, advertising or external promotion are allowed on ExOPITWALL.' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.exo_save_my_strategy(NULL,'Invalid',cfg||'{"user_id":"not allowed"}'::jsonb,NULL);
  RAISE EXCEPTION 'Expected validation rejection';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'Invalid saved strategy.' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.exo_save_my_strategy((saved->>'id')::uuid,'Stale update',cfg,'2000-01-01'::timestamptz);
  RAISE EXCEPTION 'Expected stale update rejection';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'Strategy changed or unavailable. Reload saved strategies.' THEN RAISE; END IF;
 END;
 PERFORM set_config('exo_test.strategy',updated::text,true);
END $$;

-- A registered Standard account cannot list or save strategies.
SELECT set_config('request.jwt.claim.sub',current_setting('exo_test.other'),true);
SELECT set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('exo_test.other'),'role','authenticated')::text,true);
DO $$ BEGIN
 IF public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Unexpected PRO access'; END IF;
 BEGIN
  PERFORM public.exo_list_my_strategies();
  RAISE EXCEPTION 'Standard member could list strategies';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.exo_save_my_strategy(NULL,'Blocked',current_setting('exo_test.strategy')::jsonb->'config',NULL);
  RAISE EXCEPTION 'Standard member could save a strategy';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- Even another entitled member cannot view, overwrite or delete the first user's strategy.
RESET ROLE;
INSERT INTO public.exo_driver_pro_entitlements(user_id,source) VALUES(current_setting('exo_test.other')::uuid,'complimentary');
SET LOCAL ROLE authenticated;
DO $$
DECLARE s jsonb:=current_setting('exo_test.strategy')::jsonb;
BEGIN
 IF NOT public.exo_my_driver_pro() OR jsonb_array_length(public.exo_list_my_strategies())<>0 THEN RAISE EXCEPTION 'Cross-account list leaked'; END IF;
 BEGIN
  PERFORM public.exo_save_my_strategy((s->>'id')::uuid,'Blocked',s->'config',(s->>'updatedAt')::timestamptz);
  RAISE EXCEPTION 'Cross-account update succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'Strategy changed or unavailable. Reload saved strategies.' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.exo_delete_my_strategy((s->>'id')::uuid,(s->>'updatedAt')::timestamptz);
  RAISE EXCEPTION 'Cross-account deletion succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'Strategy changed or unavailable. Reload saved strategies.' THEN RAISE; END IF;
 END;
END $$;

-- Expiration locks the first account without deleting its saved content.
RESET ROLE;
UPDATE public.exo_driver_pro_entitlements SET granted_at=now()-interval '2 days',
 expires_at=now()-interval '1 day' WHERE user_id=current_setting('exo_test.owner')::uuid;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',current_setting('exo_test.owner'),true);
SELECT set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('exo_test.owner'),'role','authenticated')::text,true);
DO $$ BEGIN
 IF public.exo_my_driver_pro() THEN RAISE EXCEPTION 'Expired PRO remained unlocked'; END IF;
 BEGIN
  PERFORM public.exo_list_my_strategies();
  RAISE EXCEPTION 'Expired member could list';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.exo_saved_strategies WHERE user_id=current_setting('exo_test.owner')::uuid)<>1
 THEN RAISE EXCEPTION 'Expiry deleted saved content'; END IF;
END $$;
-- Restore entitlement only within this rollback test and verify rightful deletion.
UPDATE public.exo_driver_pro_entitlements SET expires_at=NULL WHERE user_id=current_setting('exo_test.owner')::uuid;
SET LOCAL ROLE authenticated;
DO $$
DECLARE s jsonb:=current_setting('exo_test.strategy')::jsonb;
BEGIN
 IF NOT public.exo_delete_my_strategy((s->>'id')::uuid,(s->>'updatedAt')::timestamptz) THEN RAISE EXCEPTION 'Owner delete failed'; END IF;
 IF jsonb_array_length(public.exo_list_my_strategies())<>0 THEN RAISE EXCEPTION 'Deleted strategy still visible'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT true AS driver_pro_rollback_test_passed;
