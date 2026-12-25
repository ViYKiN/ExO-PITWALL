-- Backup of the Discord linking schema already applied through Supabase SQL Editor.
-- Do not run this a second time on the existing project.
BEGIN;

CREATE TABLE public.discord_links (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  discord_user_id text NOT NULL UNIQUE,
  discord_username text NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.discord_link_attempts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  state_hash text NOT NULL UNIQUE,
  code_verifier text NOT NULL,
  expires_at timestamptz NOT NULL
);

ALTER TABLE public.discord_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discord_link_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.discord_links FROM anon, authenticated;
REVOKE ALL ON public.discord_link_attempts FROM anon, authenticated;

GRANT SELECT ON public.discord_links TO authenticated;
GRANT ALL ON public.discord_links TO service_role;
GRANT ALL ON public.discord_link_attempts TO service_role;

CREATE POLICY "Drivers view own Discord link"
ON public.discord_links
FOR SELECT TO authenticated
USING ((SELECT auth.uid()) = user_id);

COMMIT;
