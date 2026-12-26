-- ExOPITWALL V5: separate warning categories, rolling twelve-week cycles.
-- No member-facing RPC returns strike dates, expiry dates, or timers.
-- Existing moderation actions, roles and restriction history are retained.
BEGIN;

CREATE TABLE IF NOT EXISTS public.driver_warning_strikes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 category text NOT NULL CHECK(category IN ('profile_pictures','lap_integrity','community_conduct','reporting_abuse')),
 incident_reference text NOT NULL CHECK(char_length(btrim(incident_reference)) BETWEEN 3 AND 200),
 reason text NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 1 AND 500),
 issued_at timestamptz NOT NULL DEFAULT now(),
 issued_by text NOT NULL,
 issued_by_name text NOT NULL,
 issued_by_role text NOT NULL CHECK(issued_by_role IN ('Pitwall Founder','Pitwall Admin')),
 overturned_at timestamptz,
 overturned_by text,
 overturn_reason text,
 CHECK ((overturned_at IS NULL AND overturned_by IS NULL AND overturn_reason IS NULL)
 OR (overturned_at IS NOT NULL AND overturned_by IS NOT NULL AND overturn_reason IS NOT NULL
 AND char_length(btrim(overturn_reason)) BETWEEN 1 AND 500))
);
ALTER TABLE public.driver_warning_strikes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.driver_warning_strikes FROM PUBLIC, anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS driver_warning_incident_unique ON public.driver_warning_strikes
 (user_id,category,lower(btrim(incident_reference)));
CREATE INDEX IF NOT EXISTS driver_warning_timeline_idx ON public.driver_warning_strikes(user_id,category,issued_at,id)
 WHERE overturned_at IS NULL;

ALTER TABLE public.driver_restrictions ADD COLUMN IF NOT EXISTS source_warning_id uuid
 REFERENCES public.driver_warning_strikes(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS driver_warning_restrictions_idx ON public.driver_restrictions(source_warning_id) WHERE source_warning_id IS NOT NULL;

-- Keep the existing restriction audit and extend its permitted action types.
ALTER TABLE public.driver_admin_activity DROP CONSTRAINT IF EXISTS driver_admin_activity_action_check;
ALTER TABLE public.driver_admin_activity ADD CONSTRAINT driver_admin_activity_action_check
 CHECK(action IN ('restriction_added','restriction_lifted','warning_issued','warning_overturned'));

-- Each category has independent cycles. A valid strike before the previous
-- cycle is due to expire resets every strike in that cycle. A new strike AT
-- or AFTER the boundary starts a new cycle. Overturned strikes do not extend
-- a cycle. Use 2016 hours (84 days) for an exact twelve-week interval.
CREATE OR REPLACE VIEW public.driver_warning_cycles AS
WITH ordered AS (
 SELECT w.id,w.user_id,w.category,w.issued_at,
 lag(w.issued_at) OVER(PARTITION BY w.user_id,w.category ORDER BY w.issued_at,w.id) AS previous_at
 FROM public.driver_warning_strikes w WHERE w.overturned_at IS NULL
), grouped AS (
 SELECT o.*,sum(CASE WHEN o.previous_at IS NULL OR o.issued_at>=o.previous_at+interval '2016 hours' THEN 1 ELSE 0 END)
 OVER(PARTITION BY o.user_id,o.category ORDER BY o.issued_at,o.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS cycle
 FROM ordered o
)
SELECT g.id,g.user_id,g.category,g.issued_at,
 max(g.issued_at) OVER(PARTITION BY g.user_id,g.category,g.cycle)+interval '2016 hours' AS resets_at
FROM grouped g;
REVOKE ALL ON public.driver_warning_cycles FROM PUBLIC,anon,authenticated;

-- ONLY own counts and reasons. No dates, incident references, internal IDs,
-- staff identity, reset timestamps, or history of other drivers are returned.
CREATE OR REPLACE FUNCTION public.get_my_warning_summary()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 WITH categories(category,ord) AS (
 VALUES ('profile_pictures',1),('lap_integrity',2),('community_conduct',3),('reporting_abuse',4)
 ), active AS MATERIALIZED (
 SELECT c.category,w.reason,w.issued_at,w.id
 FROM public.driver_warning_cycles c JOIN public.driver_warning_strikes w ON w.id=c.id
 WHERE c.user_id=auth.uid() AND c.resets_at>now()
 )
 SELECT jsonb_build_object('categories',jsonb_agg(jsonb_build_object(
 'category',v.category,
 'count',(SELECT count(*) FROM active a WHERE a.category=v.category),
 'reasons',coalesce((SELECT jsonb_agg(a.reason ORDER BY a.issued_at DESC,a.id)
 FROM active a WHERE a.category=v.category),'[]'::jsonb)
 ) ORDER BY v.ord)) FROM categories v;
$$;
REVOKE ALL ON FUNCTION public.get_my_warning_summary() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_warning_summary() TO authenticated;

-- Staff-only review RPC; timer, private incident reference and appeal history
-- are returned only to the Edge Function after its live Discord role check.
CREATE OR REPLACE FUNCTION public.admin_driver_warning_list(p_user uuid,p_page integer DEFAULT 1)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 WITH categories(category,ord) AS (
 VALUES ('profile_pictures',1),('lap_integrity',2),('community_conduct',3),('reporting_abuse',4)
 ), all_rows AS MATERIALIZED (
 SELECT w.id,w.category,w.incident_reference,w.reason,w.issued_at,w.issued_by_name,w.issued_by_role,
 w.overturned_at,w.overturn_reason,c.resets_at,
 coalesce(w.overturned_at IS NULL AND c.resets_at>now(),false) AS active
 FROM public.driver_warning_strikes w LEFT JOIN public.driver_warning_cycles c ON c.id=w.id
 WHERE w.user_id=p_user
 ), summary AS (
 SELECT v.category,v.ord,(SELECT count(*) FROM all_rows a WHERE a.active AND a.category=v.category) AS count,
 (SELECT max(a.resets_at) FROM all_rows a WHERE a.active AND a.category=v.category) AS resets_at
 FROM categories v
 ), paging AS (
 SELECT count(*) AS total,least(greatest(1,coalesce(p_page,1)),greatest(1,ceil(count(*)::numeric/20)::integer)) AS page
 FROM all_rows
 ), page_rows AS (
 SELECT * FROM all_rows ORDER BY active DESC,issued_at DESC,id LIMIT 20 OFFSET (((SELECT page FROM paging)-1)*20)
 )
 SELECT jsonb_build_object('categories',(SELECT jsonb_agg(jsonb_build_object('category',s.category,'count',s.count,'resets_at',s.resets_at) ORDER BY s.ord) FROM summary s),
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.active DESC,r.issued_at DESC,r.id) FROM page_rows r),'[]'::jsonb),
 'page',paging.page,'pageSize',20,'total',paging.total)
 FROM paging;
$$;
REVOKE ALL ON FUNCTION public.admin_driver_warning_list(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_driver_warning_list(uuid,integer) TO service_role;

-- Manual warnings require Founder/Admin and a unique confirmed incident.
-- Profile picture warnings are deliberately reserved for the upcoming report
-- decision workflow, which must also remove the offending image and create the
-- required six-week upload restriction. No incomplete picture penalty is issued.
CREATE OR REPLACE FUNCTION public.admin_issue_driver_warning(
 p_user uuid,p_category text,p_reference text,p_reason text,p_actor text,p_actor_name text,p_role text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE strike_id uuid; decision_at timestamptz; active_count integer; category_label text; suspension_reason text; suspended boolean:=false;
BEGIN
 IF p_role IS NULL OR p_role NOT IN ('Pitwall Founder','Pitwall Admin') OR p_actor IS NULL OR p_actor_name IS NULL
 OR p_category IS NULL OR p_category NOT IN ('lap_integrity','community_conduct','reporting_abuse')
 OR char_length(btrim(coalesce(p_reference,''))) NOT BETWEEN 3 AND 200
 OR char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'Invalid warning details.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Driver no longer exists.'; END IF;
 IF EXISTS(SELECT 1 FROM public.driver_warning_strikes w WHERE w.user_id=p_user AND w.category=p_category AND lower(btrim(w.incident_reference))=lower(btrim(p_reference)))
 THEN RAISE EXCEPTION 'A warning has already been recorded for this incident.'; END IF;
 decision_at:=clock_timestamp();
 INSERT INTO public.driver_warning_strikes(user_id,category,incident_reference,reason,issued_at,issued_by,issued_by_name,issued_by_role)
 VALUES(p_user,p_category,btrim(p_reference),btrim(p_reason),decision_at,p_actor,p_actor_name,p_role)
 RETURNING id INTO strike_id;
 SELECT count(*)::integer INTO active_count FROM public.driver_warning_cycles c
 WHERE c.user_id=p_user AND c.category=p_category AND c.resets_at>decision_at;
 INSERT INTO public.driver_admin_activity(target_user_id,actor_discord_id,actor_name,actor_role,action,feature,reason,occurred_at)
 VALUES(p_user,p_actor,p_actor_name,p_role,'warning_issued',p_category,btrim(p_reason),decision_at);
 -- A separate indefinite restriction is persisted atomically with the strike.
 -- It does not depend on a future expiry check, and overturning a warning
 -- does not silently lift an actual suspension.
 IF active_count>=3 THEN
  category_label:=CASE p_category WHEN 'lap_integrity' THEN 'Lap integrity' WHEN 'community_conduct' THEN 'Community conduct' ELSE 'Reporting abuse' END;
  suspension_reason:='Three or more active warning strikes: '||category_label||'. Manual review required.';
  IF NOT EXISTS(
   SELECT 1 FROM public.driver_restrictions r JOIN public.driver_warning_strikes w ON w.id=r.source_warning_id
   WHERE r.user_id=p_user AND r.feature='full' AND r.expires_at IS NULL AND r.lifted_at IS NULL
   AND w.category=p_category
  ) THEN
   INSERT INTO public.driver_restrictions(user_id,feature,reason,issued_at,expires_at,issued_by,issued_by_role,source_warning_id)
   VALUES(p_user,'full',suspension_reason,decision_at,NULL,p_actor,p_role,strike_id);
   INSERT INTO public.driver_admin_activity(target_user_id,actor_discord_id,actor_name,actor_role,action,feature,reason,occurred_at,expires_at)
   VALUES(p_user,p_actor,p_actor_name,p_role,'restriction_added','full',suspension_reason,decision_at,NULL);
   suspended:=true;
  END IF;
 END IF;
 RETURN jsonb_build_object('count',active_count,'suspension_added',suspended);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_issue_driver_warning(uuid,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_issue_driver_warning(uuid,text,text,text,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_overturn_driver_warning(
 p_user uuid,p_warning uuid,p_reason text,p_actor text,p_actor_name text,p_role text
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE affected public.driver_warning_strikes; decision_at timestamptz;
BEGIN
 IF p_role IS NULL OR p_role NOT IN ('Pitwall Founder','Pitwall Admin') OR p_actor IS NULL OR p_actor_name IS NULL
 OR char_length(btrim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'Invalid warning details.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Driver no longer exists.'; END IF;
 decision_at:=clock_timestamp();
 UPDATE public.driver_warning_strikes SET overturned_at=decision_at,overturned_by=p_actor,overturn_reason=btrim(p_reason)
 WHERE id=p_warning AND user_id=p_user AND overturned_at IS NULL RETURNING * INTO affected;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO public.driver_admin_activity(target_user_id,actor_discord_id,actor_name,actor_role,action,feature,reason,occurred_at)
 VALUES(p_user,p_actor,p_actor_name,p_role,'warning_overturned',affected.category,btrim(p_reason),decision_at);
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_overturn_driver_warning(uuid,uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_overturn_driver_warning(uuid,uuid,text,text,text,text) TO service_role;
COMMIT;
SELECT true AS warning_system_ready;
