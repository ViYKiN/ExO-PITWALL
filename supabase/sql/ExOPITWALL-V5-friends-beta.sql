-- Apply after ExOPITWALL-V5-driver-pro-strategy.sql. No existing users are changed.
BEGIN;
CREATE TABLE public.exo_beta_invites (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 email text NOT NULL,
 invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 invited_at timestamptz NOT NULL DEFAULT now(),
 pro_managed boolean NOT NULL DEFAULT false,
 pro_updated_at timestamptz,
 CONSTRAINT exo_beta_invites_email_check CHECK (email=lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 254)
);
ALTER TABLE public.exo_beta_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exo_beta_invites FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.exo_beta_invites TO service_role;
-- The staff Edge Function uses its service role only after a live Discord role check.

CREATE FUNCTION public.exo_beta_set_pro(p_user uuid,p_days integer,p_grant boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_invite public.exo_beta_invites%ROWTYPE; v_ent public.exo_driver_pro_entitlements%ROWTYPE;
BEGIN
 IF p_user IS NULL OR p_grant IS NULL OR (p_grant AND (p_days IS NULL OR p_days<1 OR p_days>90)) THEN
  RAISE EXCEPTION 'Invalid beta PRO request.';
 END IF;
 SELECT * INTO v_invite FROM public.exo_beta_invites WHERE user_id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Only invited beta testers can receive beta PRO.'; END IF;
 SELECT * INTO v_ent FROM public.exo_driver_pro_entitlements WHERE user_id=p_user FOR UPDATE;
 IF FOUND AND (NOT v_invite.pro_managed OR v_ent.source<>'complimentary') THEN
  RAISE EXCEPTION 'An existing PRO entitlement must be preserved.';
 END IF;
 IF p_grant THEN
  INSERT INTO public.exo_driver_pro_entitlements(user_id,granted_at,expires_at,revoked_at,source)
  VALUES(p_user,now(),now()+make_interval(days=>p_days),NULL,'complimentary')
  ON CONFLICT(user_id) DO UPDATE SET granted_at=excluded.granted_at,expires_at=excluded.expires_at,revoked_at=NULL,source='complimentary';
  UPDATE public.exo_beta_invites SET pro_managed=true,pro_updated_at=now() WHERE user_id=p_user;
 ELSE
  IF NOT v_invite.pro_managed THEN RAISE EXCEPTION 'No beta PRO grant exists.'; END IF;
  UPDATE public.exo_driver_pro_entitlements SET revoked_at=now() WHERE user_id=p_user AND source='complimentary';
  UPDATE public.exo_beta_invites SET pro_updated_at=now() WHERE user_id=p_user;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.exo_beta_set_pro(uuid,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.exo_beta_set_pro(uuid,integer,boolean) TO service_role;
COMMIT;
