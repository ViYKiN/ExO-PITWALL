-- Optional fuel-standing setting and Minimum refuel preset.
-- Existing version-1 snapshots remain valid. Absence of fuelStanding means No.
-- Only the internal validator changes; no access grants or data updates.
BEGIN;
CREATE OR REPLACE FUNCTION public.exo_strategy_config_valid(p_config jsonb)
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
 OR p_config->>'preset' NOT IN ('Balanced','Long first','Short first','Long final','Minimum refuel','Custom')
 OR jsonb_typeof(p_config->'fuelMode') IS DISTINCT FROM 'string'
 OR p_config->>'fuelMode' NOT IN ('Automatic','Manual')
 THEN RETURN false; END IF;
 r:=p_config->'race';
 IF jsonb_typeof(r) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF NOT (r ?& expected) OR EXISTS(SELECT 1 FROM jsonb_object_keys(r) AS x(key) WHERE NOT (key=ANY(expected)) AND key<>'fuelStanding')
 THEN RETURN false; END IF;
 FOR k,v IN SELECT key,value FROM jsonb_each(r) LOOP
  IF jsonb_typeof(v) IS DISTINCT FROM 'string' OR char_length(v #>> '{}')>128 THEN RETURN false; END IF;
 END LOOP;
 IF r->>'category' NOT IN ('Solo Race','Driver Swap Race')
 OR r->>'formation' NOT IN ('Short','Full')
 OR r->>'reserve' NOT IN ('0','1','2','3')
 OR (r ? 'fuelStanding' AND r->>'fuelStanding' NOT IN ('Yes','No'))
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

DO $$
DECLARE legacy jsonb:='{"version":1,"mode":"Advanced","race":{"carClass":"GT3","car":"Ford Mustang GT3","track":"Brands Hatch","duration":"30","lap":"1:23.500","fuel":"2.9","tank":"120","reserve":"1","formation":"Full","stops":"1","refuel":"Yes","tyres":"No","window":"No","open":"10","close":"20","category":"Solo Race","drivers":"2","swaps":"1","max":"0"},"preset":"Balanced","fuelMode":"Automatic","custom":[],"manual":[]}'::jsonb;
 new_config jsonb; variant jsonb;
BEGIN
 IF public.exo_strategy_config_valid(legacy) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Legacy strategy rejected'; END IF;
 new_config:=jsonb_set(jsonb_set(legacy,'{preset}','"Minimum refuel"'),'{race,fuelStanding}','"Yes"');
 IF public.exo_strategy_config_valid(new_config) IS DISTINCT FROM true THEN RAISE EXCEPTION 'New strategy rejected'; END IF;
 IF public.exo_strategy_config_valid(jsonb_set(new_config,'{race,fuelStanding}','"No"')) IS DISTINCT FROM true THEN RAISE EXCEPTION 'No setting rejected'; END IF;
 IF public.exo_strategy_config_valid(new_config #- '{race,fuelStanding}') IS DISTINCT FROM true THEN RAISE EXCEPTION 'Default No rejected'; END IF;
 FOREACH variant IN ARRAY ARRAY['true'::jsonb,'null'::jsonb,'25'::jsonb,'"Maybe"'::jsonb,'{}'::jsonb] LOOP
  IF public.exo_strategy_config_valid(jsonb_set(new_config,'{race,fuelStanding}',variant)) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Invalid fuel setting accepted'; END IF;
 END LOOP;
 IF public.exo_strategy_config_valid(jsonb_set(new_config,'{race,unknown}','"x"')) IS DISTINCT FROM false
 OR public.exo_strategy_config_valid(new_config #- '{race,car}') IS DISTINCT FROM false
 OR public.exo_strategy_config_valid(jsonb_set(new_config,'{preset}','"Unknown"')) IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'Malformed strategy accepted'; END IF;
 IF has_function_privilege('authenticated','public.exo_strategy_config_valid(jsonb)','EXECUTE')
 OR has_function_privilege('anon','public.exo_strategy_config_valid(jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'Internal validator accessible'; END IF;
END $$;
ROLLBACK;
SELECT true AS fuel_standing_rollback_passed;
