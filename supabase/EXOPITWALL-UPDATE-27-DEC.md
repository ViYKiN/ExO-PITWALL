# ExOPITWALL — 27 December update
These archives are complete replacement copies of the supplied `src/` and `supabase/` directories. They are NOT the whole project. Keep your original ZIPs and working folders until testing is successful. Do not replace the project root, .env, package.json, node_modules, .git, or other configuration.

## Included
- Lap private tickets invite the submitting driver and current Pitwall Founder, Admin, Staff. Account support invites the suspended member and current Founder/Admin only. Neither uses a hardcoded member-ID list.
- Server-only access reconciliation runs every two minutes; it checks existing known tickets in bounded batches, removes unauthorised explicit memberships, and invites current eligible staff to active, unlocked tickets. Closed or archived tickets are not re-opened to add staff. If Discord rejects removal on an archived ticket, it attempts a temporary reopen and restores the archive, keeping its lock state; restoration is recorded durably for retries.
- The pre-existing Lap Verifier role retains manually joined lap-ticket membership (it is not automatically invited and receives no support-ticket access). The ticket's original driver and bot are preserved by this reconciliation; existing approval/cancellation workflows remain responsible for removing drivers/closing tickets.
- Explicit membership revocation is periodic, not instantaneous. Active tickets are due every two minutes; closed tickets every ten minutes; a backlog, rate limits or failures can delay checks. Discord role-level Manage Threads/Administrator access overrides private membership, so existing correct parent channel permissions remain essential.
- Versioned profile picture rules acceptance, compact accepted state, View rules. Existing members who have a published picture are credited with accepting the same rules; members without a saved picture or acceptance record must accept once. Existing picture upload and reporting limits remain in place. Changing the rules requires incrementing both the SQL version function and the frontend RULES_VERSION constant, with an updated migration.
- Following tab, Follow/Unfollow on driver profiles, follower counts on cards/profiles. Self-follow and duplicates are prevented; counts exclude suspended members, and anonymous/suspended accounts cannot read or modify member data.
- Compact dashboard-only warnings/restrictions banner with View details; separate numbered strike reasons in date order, without individual strike times/expiry/countdowns. Full account suspension screen remains.

## Safe deployment order — development first
1. Keep a Git and local backup. Confirm these are the intended development project files and that the existing V5 member profiles, profile picture reports, warning system, lap ticket, and suspension-support SQL are already present in the target database. Do NOT rerun all of the old SQL scripts.
2. Apply ONLY these new SQL files in the Supabase SQL Editor, separately, in this order:
   - `sql/ExOPITWALL-V5-member-experience-update.sql`
   - `sql/ExOPITWALL-V5-private-ticket-access.sql`
   Both are transactional. Stop on any error; do not continue until resolved.
3. Replace the working project's `src/` and `supabase/` with the matching extracted folders from the two updated archives. Do not overwrite env files or any other project-root files. New Edge Functions use `functions/_shared/private-ticket-access.ts`.
4. Deploy the following Edge Functions from the development project root using the existing authenticated Supabase CLI or equivalent verified deployment method. Preserve your existing secrets and project configuration. The functions perform their own authentication; the two scheduled endpoints require the existing role sync secret.
   - `npx supabase functions deploy lap-verification --project-ref YOUR_DEVELOPMENT_PROJECT_REF --no-verify-jwt`
   - `npx supabase functions deploy member-support --project-ref YOUR_DEVELOPMENT_PROJECT_REF --no-verify-jwt`
   - `npx supabase functions deploy discord-thread-access --project-ref YOUR_DEVELOPMENT_PROJECT_REF --no-verify-jwt`
   Substitute the actual verified development ref. Shared code is bundled by CLI; do not paste only index.ts into a dashboard editor without the shared module. If you use Dashboard deployment instead, include the shared module or use CLI.
5. Review the project URL in `sql/ExOPITWALL-V5-private-ticket-access-schedule.sql`; it matches the original supplied schedule URL. If your development project differs, change the URL to its correct ref before running the new schedule SQL. It uses the existing secret from Vault. Existing community and role schedules are unchanged.
6. Run `npm run dev` using the existing app project root. Run `npm run build` once the dependencies and environment are in place. Existing localhost:5174 CORS values have been preserved.
7. Test Discord and site behaviours before deployment. Do not push to production until the results below pass.

## Manual acceptance checklist
- With a normal linked driver, create a new lap ticket. Check driver, Staff-only, Admin-only and Founder can see it; ordinary drivers cannot. Submit, review/reject or approve an actual test lap and confirm old behaviour.
- Create a suspension support ticket with a test suspended account. Check the member, Founder and Admin can see it; Staff-only and Lap Verifier-only cannot (including via the thread list). No test should use a real member's private evidence.
- With test staff accounts, remove their staff role, wait for scheduled reconciliation, and verify explicit membership disappears. If they retain an eligible Founder/Admin role, they retain appropriate access. Check a closed/archived test ticket remains archived and locked. If role-level Manage Threads permissions confer access, review the server permissions; the bot cannot override them. Test the new schedule and review function logs for non-200 responses.
- In a test profile accept picture rules, close/reopen and sign in from another device; compact accepted state remains, View rules opens and Hide rules collapses. Verify picture upload, remove and report functionality, restriction ban and rejection of a previously removed image. Verify a rule version change requires reacceptance using a development-only version update.
- Follow/unfollow a second test driver and refresh both accounts. Check count and Following list, search/pagination, no self-follow, privacy and suspended-account behaviour.
- Test an account with one/then multiple test strikes and restrictions. Banner shows under Dashboard heading only for affected member, details open correct account section, numbered strike reasons show independently, banner disappears after restrictions/strikes are removed. Full suspension remains a separate screen.

## Checks performed in the isolated source workspace
- Parsed all 32 supplied JavaScript/JSX files successfully.
- Transformed and syntax-checked modified/new TypeScript functions.
- Six mocked Discord tests passed, including role changes, membership pagination, private thread validation, support separation, locked archive restoration, and unauthorized scheduled request rejection. Run `node --test supabase/tests/private-ticket-access.test.mjs` with Node 24+.
- ZIP integrity and original-file comparison checked. No live calls or deployment performed.
- Full Vite build, SQL execution, UI interaction and live Discord/Supabase integration were NOT possible from these two source-only archives. Complete these on your development environment.
