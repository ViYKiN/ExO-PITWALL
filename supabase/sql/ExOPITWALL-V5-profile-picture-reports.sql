-- Small JPEG thumbnails, transactional removal and evidence snapshots.
-- No original private picture is shared until its owner explicitly publishes it.
BEGIN;
CREATE TABLE IF NOT EXISTS public.member_profile_pictures (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 image text CHECK(image IS NULL OR octet_length(image)<=87384),
 fingerprint text,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((image IS NULL)=(fingerprint IS NULL))
);
CREATE TABLE IF NOT EXISTS public.profile_picture_reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 target_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 display_name text NOT NULL,
 fingerprint text NOT NULL,
 evidence text CHECK(evidence IS NULL OR octet_length(evidence)<=87384),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','upheld','dismissed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 decided_at timestamptz,
 decided_by text,
 decision_reason text,
 warning_id uuid REFERENCES public.driver_warning_strikes(id) ON DELETE SET NULL,
 notification_id text,
 notify_after timestamptz NOT NULL DEFAULT now(),
 notify_lease_until timestamptz,
 notify_attempts integer NOT NULL DEFAULT 0,
 UNIQUE(target_user_id,fingerprint)
);
CREATE TABLE IF NOT EXISTS public.profile_picture_report_submissions (
 report_id uuid NOT NULL REFERENCES public.profile_picture_reports(id) ON DELETE CASCADE,
 reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 3 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(report_id,reporter_id)
);
CREATE INDEX IF NOT EXISTS profile_picture_reports_queue_idx ON public.profile_picture_reports(status,created_at);
CREATE INDEX IF NOT EXISTS profile_picture_reporter_idx ON public.profile_picture_report_submissions(reporter_id,created_at);
ALTER TABLE public.member_profile_pictures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_picture_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_picture_report_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_profile_pictures,public.profile_picture_reports,public.profile_picture_report_submissions FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.member_profile_pictures,public.profile_picture_reports,public.profile_picture_report_submissions TO service_role;

CREATE OR REPLACE FUNCTION public.get_my_profile_picture()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 SELECT jsonb_build_object('initialized',true,'image',p.image,'revision',p.revision)
 INTO v FROM public.member_profile_pictures p WHERE p.user_id=auth.uid();
 RETURN coalesce(v,jsonb_build_object('initialized',false,'image',NULL,'revision',NULL));
END; $$;
REVOKE ALL ON FUNCTION public.get_my_profile_picture() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_profile_picture() TO authenticated;

CREATE OR REPLACE FUNCTION public.save_my_profile_picture(p_image text,p_acknowledged boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE me uuid:=auth.uid(); bytes bytea; canonical text; digest text;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF p_image IS NOT NULL THEN
  IF public.driver_is_restricted(me,'avatar') THEN RAISE EXCEPTION 'Profile picture uploads are restricted.'; END IF;
  IF p_acknowledged IS DISTINCT FROM true THEN RAISE EXCEPTION 'Accept the profile picture rules first.'; END IF;
  IF octet_length(p_image)>87384 THEN RAISE EXCEPTION 'Image is too large.'; END IF;
  BEGIN bytes:=decode(p_image,'base64'); EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Invalid image.'; END;
  IF octet_length(bytes) NOT BETWEEN 4 AND 65536 OR substring(bytes FROM 1 FOR 3)<>decode('ffd8ff','hex')
  OR substring(bytes FROM octet_length(bytes)-1 FOR 2)<>decode('ffd9','hex') THEN RAISE EXCEPTION 'Invalid JPEG image.'; END IF;
  canonical:=replace(encode(bytes,'base64'),chr(10),'');
  digest:=encode(sha256(bytes),'hex');
  IF EXISTS(SELECT 1 FROM public.profile_picture_reports r WHERE r.target_user_id=me AND r.fingerprint=digest AND r.status='upheld' AND EXISTS(
    SELECT 1 FROM public.driver_warning_strikes w WHERE w.id=r.warning_id AND w.overturned_at IS NULL
  )) THEN RAISE EXCEPTION 'This picture was previously removed by staff.'; END IF;
  IF EXISTS(SELECT 1 FROM public.member_profile_pictures p WHERE p.user_id=me AND p.updated_at>now()-interval '10 seconds' AND p.fingerprint IS DISTINCT FROM digest)
  THEN RAISE EXCEPTION 'Wait a few seconds before changing your picture again.'; END IF;
 END IF;
 INSERT INTO public.member_profile_pictures(user_id,image,fingerprint)
 VALUES(me,canonical,digest)
 ON CONFLICT(user_id) DO UPDATE SET image=excluded.image,fingerprint=excluded.fingerprint,revision=gen_random_uuid(),updated_at=clock_timestamp();
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.save_my_profile_picture(text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_my_profile_picture(text,boolean) TO authenticated;

-- Only explicitly published member profiles. No private IDs or storage URLs.
CREATE OR REPLACE FUNCTION public.get_member_profile_pictures(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $$
DECLARE v jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF coalesce(cardinality(p_ids),0)>24 THEN RAISE EXCEPTION 'Too many profiles.'; END IF;
 SELECT coalesce(jsonb_object_agg(m.public_id::text,jsonb_build_object('image',p.image,'revision',p.revision)),'{}'::jsonb)
 INTO v FROM public.member_driver_profiles m JOIN public.member_profile_pictures p ON p.user_id=m.user_id
 WHERE m.public_id=ANY(p_ids) AND p.image IS NOT NULL AND NOT public.driver_is_restricted(m.user_id,'full');
 RETURN v;
END; $$;
REVOKE ALL ON FUNCTION public.get_member_profile_pictures(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_member_profile_pictures(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.report_member_picture(p_public_id uuid,p_revision uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE me uuid:=auth.uid(); target uuid; label text; pic public.member_profile_pictures; rid uuid; case_status text;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Enter a reason (3 to 500 characters).'; END IF;
 SELECT m.user_id,m.display_name INTO target,label FROM public.member_driver_profiles m WHERE m.public_id=p_public_id;
 IF target IS NULL OR target=me THEN RAISE EXCEPTION 'Select another member.'; END IF;
 -- Identical lock order for reports involving two users.
 PERFORM 1 FROM auth.users WHERE id IN (me,target) ORDER BY id FOR UPDATE;
 IF NOT public.exo_member_profiles_allowed() OR public.driver_is_restricted(target,'full') THEN RAISE EXCEPTION 'This profile is not available.'; END IF;
 SELECT * INTO pic FROM public.member_profile_pictures WHERE user_id=target;
 IF NOT FOUND OR pic.image IS NULL OR pic.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'This picture has changed. Reopen the profile.'; END IF;
 SELECT r.id,r.status INTO rid,case_status FROM public.profile_picture_reports r WHERE r.target_user_id=target AND r.fingerprint=pic.fingerprint;
 IF rid IS NOT NULL AND (case_status<>'pending' OR EXISTS(SELECT 1 FROM public.profile_picture_report_submissions s WHERE s.report_id=rid AND s.reporter_id=me))
 THEN RETURN jsonb_build_object('accepted',true); END IF;
 IF (SELECT count(*) FROM public.profile_picture_report_submissions s WHERE s.reporter_id=me AND s.created_at>now()-interval '1 hour')>=10
 THEN RAISE EXCEPTION 'Too many reports. Please try again later.'; END IF;
 IF rid IS NULL THEN
  INSERT INTO public.profile_picture_reports(target_user_id,display_name,fingerprint,evidence)
  VALUES(target,label,pic.fingerprint,pic.image) RETURNING id INTO rid;
 END IF;
 INSERT INTO public.profile_picture_report_submissions(report_id,reporter_id,reason) VALUES(rid,me,btrim(p_reason)) ON CONFLICT DO NOTHING;
 RETURN jsonb_build_object('accepted',true);
END; $$;
REVOKE ALL ON FUNCTION public.report_member_picture(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.report_member_picture(uuid,uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_picture_report_list(p_status text,p_page integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 WITH visible AS MATERIALIZED (
 SELECT r.id,r.display_name,r.status,r.created_at,r.decided_at,r.decided_by,r.decision_reason,
 (SELECT count(*) FROM public.profile_picture_report_submissions s WHERE s.report_id=r.id) AS reports
 FROM public.profile_picture_reports r WHERE p_status='all' OR r.status=p_status
 ), paging AS (
 SELECT count(*) AS total,least(greatest(1,coalesce(p_page,1)),greatest(1,ceil(count(*)::numeric/20)::integer)) AS page FROM visible
 ), page_rows AS (
 SELECT * FROM visible ORDER BY created_at DESC,id LIMIT 20 OFFSET ((SELECT page-1 FROM paging)*20)
 )
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.created_at DESC,v.id) FROM page_rows v),'[]'::jsonb),'total',total,'page',page,'pageSize',20) FROM paging;
$$;
REVOKE ALL ON FUNCTION public.admin_picture_report_list(text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_picture_report_list(text,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_picture_report_detail(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT jsonb_build_object('id',r.id,'display_name',r.display_name,'status',r.status,'created_at',r.created_at,
 'evidence',r.evidence,'decided_at',r.decided_at,'decided_by',r.decided_by,'decision_reason',r.decision_reason,
 'active_strikes',(SELECT count(*) FROM public.driver_warning_cycles c WHERE c.user_id=r.target_user_id AND c.category='profile_pictures' AND c.resets_at>now()),
 'submissions',coalesce((SELECT jsonb_agg(jsonb_build_object('reason',s.reason,'created_at',s.created_at) ORDER BY s.created_at) FROM (SELECT reason,created_at FROM public.profile_picture_report_submissions WHERE report_id=r.id ORDER BY created_at LIMIT 100) s),'[]'::jsonb))
 FROM public.profile_picture_reports r WHERE r.id=p_id;
$$;
REVOKE ALL ON FUNCTION public.admin_picture_report_detail(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_picture_report_detail(uuid) TO service_role;

ALTER TABLE public.driver_admin_activity DROP CONSTRAINT IF EXISTS driver_admin_activity_action_check;
ALTER TABLE public.driver_admin_activity ADD CONSTRAINT driver_admin_activity_action_check
 CHECK(action IN ('restriction_added','restriction_lifted','warning_issued','warning_overturned','picture_report_dismissed'));

CREATE OR REPLACE FUNCTION public.admin_decide_picture_report(p_id uuid,p_target uuid,p_uphold boolean,p_reason text,p_actor text,p_actor_name text,p_role text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE r public.profile_picture_reports; strike_id uuid; at_time timestamptz; strikes integer:=0; suspended boolean:=false;
BEGIN
 IF p_role IS NULL OR p_role NOT IN ('Pitwall Founder','Pitwall Admin') OR p_actor IS NULL OR p_actor_name IS NULL
 OR p_uphold IS NULL OR char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid decision.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=p_target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Driver no longer exists.'; END IF;
 SELECT * INTO r FROM public.profile_picture_reports WHERE id=p_id AND target_user_id=p_target FOR UPDATE;
 IF NOT FOUND OR r.status<>'pending' THEN RAISE EXCEPTION 'This report has already been decided.'; END IF;
 at_time:=clock_timestamp();
 IF p_uphold THEN
  INSERT INTO public.driver_warning_strikes(user_id,category,incident_reference,reason,issued_at,issued_by,issued_by_name,issued_by_role)
  VALUES(p_target,'profile_pictures','picture-report:'||r.id,btrim(p_reason),at_time,p_actor,p_actor_name,p_role) RETURNING id INTO strike_id;
  INSERT INTO public.member_profile_pictures(user_id,image,fingerprint) VALUES(p_target,NULL,NULL)
  ON CONFLICT(user_id) DO UPDATE SET image=NULL,fingerprint=NULL,revision=gen_random_uuid(),updated_at=at_time;
  INSERT INTO public.driver_restrictions(user_id,feature,reason,issued_at,expires_at,issued_by,issued_by_role,source_warning_id)
  VALUES(p_target,'avatar','Confirmed profile picture violation.',at_time,at_time+interval '1008 hours',p_actor,p_role,strike_id);
  INSERT INTO public.driver_admin_activity(target_user_id,actor_discord_id,actor_name,actor_role,action,feature,reason,occurred_at,expires_at)
  VALUES(p_target,p_actor,p_actor_name,p_role,'restriction_added','avatar','Confirmed profile picture violation.',at_time,at_time+interval '1008 hours');
  INSERT INTO public.driver_admin_activity(target_user_id,actor_discord_id,actor_name,actor_role,action,feature,reason,occurred_at)
  VALUES(p_target,p_actor,p_actor_name,p_role,'warning_issued','profile_pictures',btrim(p_reason),at_time);
  SELECT count(*)::integer INTO strikes FROM public.driver_warning_cycles c WHERE c.user_id=p_target AND c.category='profile_pictures' AND c.resets_at>at_time;
  IF strikes>=3 AND NOT EXISTS(SELECT 1 FROM public.driver_restrictions x JOIN public.driver_warning_strikes w ON w.id=x.source_warning_id WHERE x.user_id=p_target AND x.feature='full' AND x.expires_at IS NULL AND x.lifted_at IS NULL AND w.category='profile_pictures') THEN
   INSERT INTO public.driver_restrictions(user_id,feature,reason,issued_at,expires_at,issued_by,issued_by_role,source_warning_id)
   VALUES(p_target,'full','Three or more active warning strikes: Profile pictures. Manual review required.',at_time,NULL,p_actor,p_role,strike_id);
   INSERT INTO public.driver_admin_activity(target_user_id,actor_discord_id,actor_name,actor_role,action,feature,reason,occurred_at)
   VALUES(p_target,p_actor,p_actor_name,p_role,'restriction_added','full','Three or more active warning strikes: Profile pictures. Manual review required.',at_time);
   suspended:=true;
  END IF;
 ELSE
  INSERT INTO public.driver_admin_activity(target_user_id,actor_discord_id,actor_name,actor_role,action,feature,reason,occurred_at)
  VALUES(p_target,p_actor,p_actor_name,p_role,'picture_report_dismissed','profile_pictures',btrim(p_reason),at_time);
 END IF;
 UPDATE public.profile_picture_reports SET status=CASE WHEN p_uphold THEN 'upheld' ELSE 'dismissed' END,decided_at=at_time,decided_by=p_actor_name,decision_reason=btrim(p_reason),warning_id=strike_id WHERE id=p_id;
 RETURN jsonb_build_object('ok',true,'count',strikes,'suspension_added',suspended);
END; $$;
REVOKE ALL ON FUNCTION public.admin_decide_picture_report(uuid,uuid,boolean,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_decide_picture_report(uuid,uuid,boolean,text,text,text,text) TO service_role;

-- Durable notification claim: overlapping scheduled runs cannot claim the same report.
CREATE OR REPLACE FUNCTION public.claim_picture_report_notifications()
RETURNS TABLE(id uuid,display_name text,notify_attempts integer) LANGUAGE sql SECURITY DEFINER SET search_path=''
AS $$
 UPDATE public.profile_picture_reports r SET notify_lease_until=now()+interval '2 minutes',notify_attempts=least(r.notify_attempts+1,100000)
 WHERE r.id IN (SELECT a.id FROM public.profile_picture_reports a WHERE a.status='pending' AND a.notification_id IS NULL AND a.notify_after<=now() AND (a.notify_lease_until IS NULL OR a.notify_lease_until<=now()) ORDER BY a.created_at LIMIT 5 FOR UPDATE SKIP LOCKED)
 RETURNING r.id,r.display_name,r.notify_attempts;
$$;
REVOKE ALL ON FUNCTION public.claim_picture_report_notifications() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_picture_report_notifications() TO service_role;

-- Pending and appeal-relevant evidence is retained. Resolved evidence may be
-- erased after 12 weeks, only when no related active warning or suspension remains.
CREATE OR REPLACE FUNCTION public.prune_picture_report_evidence()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=''
AS $$
 UPDATE public.profile_picture_reports r SET evidence=NULL
 WHERE r.evidence IS NOT NULL AND r.decided_at<now()-interval '2016 hours'
 AND NOT EXISTS(SELECT 1 FROM public.driver_warning_cycles c WHERE c.id=r.warning_id AND c.resets_at>now())
 AND NOT EXISTS(SELECT 1 FROM public.driver_restrictions x WHERE x.user_id=r.target_user_id AND x.feature='full' AND x.lifted_at IS NULL AND (x.expires_at IS NULL OR x.expires_at>now()));
$$;
REVOKE ALL ON FUNCTION public.prune_picture_report_evidence() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prune_picture_report_evidence() TO service_role;

-- One private appeal thread per suspension incident, not one per click.
CREATE TABLE IF NOT EXISTS public.suspension_support_tickets(
 restriction_id uuid PRIMARY KEY REFERENCES public.driver_restrictions(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 reference uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 thread_id text,
 discord_user_id text,
 lease_until timestamptz,
 ready boolean NOT NULL DEFAULT false
);
ALTER TABLE public.suspension_support_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.suspension_support_tickets FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.suspension_support_tickets TO service_role;

CREATE OR REPLACE FUNCTION public.claim_suspension_support(p_user uuid)
RETURNS SETOF public.suspension_support_tickets LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE rid uuid;
BEGIN
 PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
 SELECT r.id INTO rid FROM public.driver_restrictions r WHERE r.user_id=p_user AND r.feature='full' AND r.lifted_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()) ORDER BY r.issued_at DESC,r.id LIMIT 1;
 IF rid IS NULL THEN RETURN; END IF;
 INSERT INTO public.suspension_support_tickets(restriction_id,user_id) VALUES(rid,p_user) ON CONFLICT DO NOTHING;
 RETURN QUERY UPDATE public.suspension_support_tickets t SET lease_until=now()+interval '3 minutes'
 WHERE t.restriction_id=rid AND (t.lease_until IS NULL OR t.lease_until<=now()) RETURNING t.*;
END; $$;
REVOKE ALL ON FUNCTION public.claim_suspension_support(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_suspension_support(uuid) TO service_role;

COMMIT;
SELECT true AS profile_picture_reports_ready;
