# Race Strategy layout and Driver PRO membership indicators

Incremental patch for the **already applied** Race Strategy PRO update. Do not reapply the original patch or replace project directories.

- Advanced: shared race inputs in an expandable summary, compact presets and manual fuel fields on the left, sticky live results with all-stint table and selectable detailed stint on the right. Narrow screens stack with jump buttons. Standard calculator calculations, all original race inputs and saved strategy APIs remain unchanged. No new simulator data or calculation engine changes.
- Driver PRO card on dashboard and own profile, lifetime or timed countdown, server-derived expiration and amber warning below seven days. Expiry is expressed in UK time. Active badge on registered-member cards and profiles; **only the boolean badge** is public to registered members. Dates are available solely via the caller's private RPC. No active card for Standard members; no changes to existing grants. Existing public directory polling refreshes badges at most every minute and on focus.
- The original boolean entitlement RPC and saved strategy RPCs remain unchanged. New clients can use the old boolean RPC if the status endpoint is not yet installed (no invented countdown or lifetime label). The new private status check continues to enforce existing access restrictions; the server is authoritative. Client countdown is not a billing or access-control mechanism.
- No Team PRO or payment features are added. No live database commands or deployment performed.

## Installation order (owner-controlled)
1. Apply the patch after `git apply --check`. Run `node --test tests/*.test.mjs` and `npm.cmd run build`.
2. Review and execute **only** `supabase/tests/driver-pro-membership-rollback.sql` for the approval test. It runs the exact migration inside a transaction, uses two registered unrestricted test identities, temporarily adjusts test entitlement rows, inserts missing member profiles only for those accounts, and ends with ROLLBACK. It verifies privacy, grants, timed, lifetime, expired and revoked states. No permanent changes. Stop on any error. Run read-only checks to confirm no new function persisted.
3. After explicit approval, install `supabase/sql/ExOPITWALL-V5-driver-pro-membership.sql` once. It adds the two functions and extends the existing profile projections by one boolean; it does not change entitlement rows, account data or saved strategies.
4. Check local Vite on port 5174 before opening. Test Founder (Lifetime PRO), Standard test account (no private countdown, no PRO access, sees Founder badge when published), and signed-out. On desktop and mobile, verify compact race input summary/edit, custom and preset stint controls, manual fuel inputs, selected stint and timeline, remaining fuel warnings, save/load/rename/duplicate/delete, Standard and existing profile privacy. A timed grant should be tested only with an explicitly approved test entitlement; don't change Founder or real member grants just to test.
5. Commit and push development only after approval. No production merge or deployment.

## Test status
Source-based tests, JSX parsing, patch application and existing regression tests can be run in this isolated source workspace. Full Vite build, real account interactions, visual responsive checks and SQL execution are to be verified on the user's setup. The database rollback test is prepared but not run here.
