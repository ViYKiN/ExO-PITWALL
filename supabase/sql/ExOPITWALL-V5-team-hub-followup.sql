-- Team Hub follow-up. Requires the installed approved Stage 1 schema.
-- Review and test in a rollback transaction before permanent installation.
BEGIN;

CREATE TABLE public.exo_team_logo_rule_acceptance(
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 version integer NOT NULL, accepted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.exo_team_logo_rule_acceptance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_team_logo_rule_acceptance FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.exo_team_logo_rules_version() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT 1 $$;
REVOKE ALL ON FUNCTION public.exo_team_logo_rules_version() FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.exo_get_my_team_logo_rules()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 RETURN jsonb_build_object('version',public.exo_team_logo_rules_version(),'accepted',EXISTS(
 SELECT 1 FROM public.exo_team_logo_rule_acceptance WHERE user_id=auth.uid() AND version=public.exo_team_logo_rules_version()));
END $$;
REVOKE ALL ON FUNCTION public.exo_get_my_team_logo_rules() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_get_my_team_logo_rules() TO authenticated;
CREATE FUNCTION public.exo_accept_team_logo_rules(p_version integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.exo_member_profiles_allowed() OR NOT EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=auth.uid() AND role IN ('owner','manager')) THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
 IF p_version IS DISTINCT FROM public.exo_team_logo_rules_version() THEN RAISE EXCEPTION 'Reload to read the current team picture rules.'; END IF;
 INSERT INTO public.exo_team_logo_rule_acceptance(user_id,version) VALUES(auth.uid(),p_version)
 ON CONFLICT(user_id) DO UPDATE SET version=excluded.version,accepted_at=now();
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.exo_accept_team_logo_rules(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_accept_team_logo_rules(integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.exo_team_save_logo(p_team uuid,p_image text,p_acknowledged boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); bytes bytea; fingerprint_value text;
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF NOT public.exo_member_profiles_allowed() OR NOT EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=me AND team_id=p_team AND role IN ('owner','manager')) THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
 IF p_image IS NULL THEN DELETE FROM public.exo_team_logos WHERE team_id=p_team; RETURN true; END IF;
 IF public.driver_is_restricted(me,'avatar') THEN RAISE EXCEPTION 'Picture uploads are restricted.'; END IF;
 IF p_acknowledged IS DISTINCT FROM true OR NOT EXISTS(SELECT 1 FROM public.exo_team_logo_rule_acceptance WHERE user_id=me AND version=public.exo_team_logo_rules_version()) THEN RAISE EXCEPTION 'Accept the team logo rules first.'; END IF;
 IF char_length(p_image)>87384 OR p_image !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RAISE EXCEPTION 'Invalid team logo.'; END IF;
 bytes:=decode(p_image,'base64');
 IF octet_length(bytes)>65536 OR octet_length(bytes)<4 OR substring(bytes FROM 1 FOR 3)<>decode('ffd8ff','hex') OR substring(bytes FROM octet_length(bytes)-1 FOR 2)<>decode('ffd9','hex') THEN RAISE EXCEPTION 'Invalid team logo.'; END IF;
 fingerprint_value:=md5(bytes);
 IF EXISTS(SELECT 1 FROM public.exo_team_logo_reports r WHERE r.team_id=p_team AND r.fingerprint=fingerprint_value AND r.status='upheld') THEN RAISE EXCEPTION 'This logo was previously removed by staff.'; END IF;
 IF EXISTS(SELECT 1 FROM public.exo_team_logos WHERE team_id=p_team AND updated_at>now()-interval '10 seconds') THEN RAISE EXCEPTION 'Wait a few seconds before changing the logo.'; END IF;
 INSERT INTO public.exo_team_logos(team_id,uploaded_by,image,fingerprint) VALUES(p_team,me,encode(bytes,'base64'),fingerprint_value)
 ON CONFLICT(team_id) DO UPDATE SET uploaded_by=excluded.uploaded_by,image=excluded.image,fingerprint=excluded.fingerprint,revision=gen_random_uuid(),updated_at=now();
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_save_logo(uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_save_logo(uuid,text,boolean) TO authenticated;
-- Single-use links are free. Only the creator receives the plaintext secret once.
CREATE TABLE public.exo_team_invite_links(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 team_id uuid NOT NULL REFERENCES public.exo_teams(id) ON DELETE CASCADE,
 issuer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 token_hash bytea NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT (now()+interval '7 days'),
 revoked_at timestamptz, used_at timestamptz,
 used_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX exo_team_invite_links_team ON public.exo_team_invite_links(team_id,created_at DESC);
ALTER TABLE public.exo_team_invite_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_team_invite_links FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.exo_team_link_valid(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.exo_team_invite_links l
 JOIN public.exo_teams t ON t.id=l.team_id
 JOIN public.exo_team_members m ON m.team_id=l.team_id AND m.user_id=l.issuer_id AND m.role IN ('owner','manager')
 WHERE l.id=p_id AND l.used_at IS NULL AND l.revoked_at IS NULL AND l.expires_at>now() AND t.recruitment<>'closed'
 AND NOT public.driver_is_restricted(l.issuer_id,'full'))
$$;
REVOKE ALL ON FUNCTION public.exo_team_link_valid(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.exo_team_create_invite_link(p_team uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); token text; link public.exo_team_invite_links%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF NOT public.exo_member_profiles_allowed() OR NOT EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=me AND team_id=p_team AND role IN ('owner','manager')) THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.exo_teams WHERE id=p_team AND recruitment<>'closed') THEN RAISE EXCEPTION 'Recruitment is closed.'; END IF;
 IF (SELECT count(*) FROM public.exo_team_invite_links WHERE team_id=p_team AND public.exo_team_link_valid(id))>=10
 OR (SELECT count(*) FROM public.exo_team_invite_links WHERE team_id=p_team AND created_at>now()-interval '24 hours')>=30 THEN RAISE EXCEPTION 'Invite link limit reached.'; END IF;
 DELETE FROM public.exo_team_invite_links WHERE team_id=p_team AND expires_at<now()-interval '30 days';
 token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 INSERT INTO public.exo_team_invite_links(team_id,issuer_id,token_hash) VALUES(p_team,me,sha256(convert_to(token,'UTF8'))) RETURNING * INTO link;
 RETURN jsonb_build_object('token',token,'id',link.id,'expiresAt',link.expires_at);
END $$;
REVOKE ALL ON FUNCTION public.exo_team_create_invite_link(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_create_invite_link(uuid) TO authenticated;

CREATE FUNCTION public.exo_team_list_invite_links(p_team uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.exo_member_profiles_allowed() OR NOT EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=auth.uid() AND team_id=p_team AND role IN ('owner','manager')) THEN RAISE EXCEPTION 'Team management permission required.'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id,'createdAt',l.created_at,'expiresAt',l.expires_at,
 'status',CASE WHEN l.used_at IS NOT NULL THEN 'Used' WHEN l.revoked_at IS NOT NULL THEN 'Cancelled' WHEN l.expires_at<=now() THEN 'Expired' WHEN public.exo_team_link_valid(l.id) THEN 'Active' ELSE 'Unavailable' END) ORDER BY l.created_at DESC,l.id)
 FROM (SELECT id,created_at,expires_at,used_at,revoked_at FROM public.exo_team_invite_links WHERE team_id=p_team ORDER BY (used_at IS NULL AND revoked_at IS NULL AND expires_at>now()) DESC,created_at DESC,id LIMIT 40) l),'[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.exo_team_list_invite_links(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_list_invite_links(uuid) TO authenticated;

CREATE FUNCTION public.exo_team_revoke_invite_link(p_link uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 UPDATE public.exo_team_invite_links l SET revoked_at=now()
 WHERE l.id=p_link AND l.used_at IS NULL AND l.revoked_at IS NULL AND EXISTS(SELECT 1 FROM public.exo_team_members m WHERE m.team_id=l.team_id AND m.user_id=auth.uid() AND m.role IN ('owner','manager'));
 IF NOT FOUND THEN RAISE EXCEPTION 'Invite link no longer available.'; END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_revoke_invite_link(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_revoke_invite_link(uuid) TO authenticated;

CREATE FUNCTION public.exo_team_preview_invite_link(p_token text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE link public.exo_team_invite_links%ROWTYPE; result jsonb;
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 SELECT * INTO link FROM public.exo_team_invite_links WHERE token_hash=sha256(convert_to(p_token,'UTF8'));
 IF NOT FOUND OR NOT public.exo_team_link_valid(link.id) THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('teamId',link.team_id,'name',name,'tag',tag,'about',about,'requirePublicLaps',require_public_laps,'expiresAt',link.expires_at)
 INTO result FROM public.exo_teams WHERE id=link.team_id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_preview_invite_link(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_preview_invite_link(text) TO authenticated;

CREATE FUNCTION public.exo_team_accept_invite_link(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); link public.exo_team_invite_links%ROWTYPE; t public.exo_teams%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(673241,1);
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 PERFORM 1 FROM auth.users WHERE id=me FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invite link no longer available.'; END IF;
 SELECT * INTO link FROM public.exo_team_invite_links WHERE token_hash=sha256(convert_to(p_token,'UTF8')) FOR UPDATE;
 IF NOT FOUND OR NOT public.exo_team_link_valid(link.id) THEN RAISE EXCEPTION 'Invite link no longer available.'; END IF;
 SELECT * INTO t FROM public.exo_teams WHERE id=link.team_id FOR UPDATE;
 IF NOT FOUND OR t.recruitment='closed' THEN RAISE EXCEPTION 'Recruitment is closed.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.member_driver_profiles WHERE user_id=me) THEN RAISE EXCEPTION 'Save your member driver profile first.'; END IF;
 IF EXISTS(SELECT 1 FROM public.exo_team_members WHERE user_id=me) THEN RAISE EXCEPTION 'Leave your current team before joining another.'; END IF;
 IF t.require_public_laps AND NOT public.exo_team_has_public_laps(me) THEN RAISE EXCEPTION 'This team requires at least one publicly shared eligible lap.'; END IF;
 IF (SELECT count(*) FROM public.exo_team_members WHERE team_id=t.id)>=100 THEN RAISE EXCEPTION 'Team driver limit reached.'; END IF;
 INSERT INTO public.exo_team_members(user_id,team_id,role) VALUES(me,t.id,'driver');
 UPDATE public.exo_team_invite_links SET used_at=now(),used_by=me WHERE id=link.id;
 PERFORM public.exo_team_notice(me,t.name,'invitation','Accepted');
 DELETE FROM public.exo_team_requests WHERE user_id=me;
 RETURN jsonb_build_object('ok',true,'teamId',t.id);
END $$;
REVOKE ALL ON FUNCTION public.exo_team_accept_invite_link(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_accept_invite_link(text) TO authenticated;

-- Permanent cancellation if recruitment closes or the issuer loses management.
CREATE FUNCTION public.exo_team_cancel_links_on_close() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.recruitment='closed' AND OLD.recruitment IS DISTINCT FROM NEW.recruitment THEN
 UPDATE public.exo_team_invite_links SET revoked_at=now() WHERE team_id=NEW.id AND used_at IS NULL AND revoked_at IS NULL;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_cancel_links_on_close() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER exo_team_cancel_links_on_close AFTER UPDATE OF recruitment ON public.exo_teams FOR EACH ROW EXECUTE FUNCTION public.exo_team_cancel_links_on_close();
CREATE FUNCTION public.exo_team_cancel_links_on_role_loss() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF OLD.role IN ('owner','manager') THEN
 IF TG_OP='DELETE' THEN
 UPDATE public.exo_team_invite_links SET revoked_at=now() WHERE team_id=OLD.team_id AND issuer_id=OLD.user_id AND used_at IS NULL AND revoked_at IS NULL;
 ELSIF NEW.role NOT IN ('owner','manager') OR NEW.team_id IS DISTINCT FROM OLD.team_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
 UPDATE public.exo_team_invite_links SET revoked_at=now() WHERE team_id=OLD.team_id AND issuer_id=OLD.user_id AND used_at IS NULL AND revoked_at IS NULL;
 END IF;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.exo_team_cancel_links_on_role_loss() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER exo_team_cancel_links_on_role_loss AFTER DELETE OR UPDATE OF role,team_id,user_id ON public.exo_team_members FOR EACH ROW EXECUTE FUNCTION public.exo_team_cancel_links_on_role_loss();
-- Only an ownership flag, never the uploader auth ID, is visible to the viewer.
CREATE OR REPLACE FUNCTION public.exo_team_logos_for(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.exo_member_profiles_allowed() THEN RAISE EXCEPTION 'Registered member access required.'; END IF;
 IF coalesce(cardinality(p_ids),0)>24 THEN RAISE EXCEPTION 'Too many teams.'; END IF;
 RETURN coalesce((SELECT jsonb_object_agg(team_id,jsonb_build_object('image',image,'revision',revision,'mine',coalesce(uploaded_by=auth.uid(),false))) FROM public.exo_team_logos WHERE team_id=ANY(p_ids)),'{}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.exo_team_logos_for(uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_team_logos_for(uuid[]) TO authenticated;
COMMIT;
SELECT true AS team_hub_followup_ready;
