# ExOPITWALL V5 development instructions

## Project information

- Owner: Sean
- Branch: v5-development
- Approved checkpoint: ecffd10
- Stack: React, Vite, Supabase, GitHub and Vercel.
- Primary simulator: Assetto Corsa Competizione.
- Primary platforms: PS5 and Xbox Series X|S.
- Existing memberships: ExOPITWALL BASIC (FREE) and ExOPITWALL PRO (PREMIUM).
- Team capacity: BASIC 5 drivers, PRO 50 drivers, including the owner.

## Development rules

- Preserve existing functionality, accounts, records and permissions.
- Never deploy, publish, push to GitHub or modify the production database without my explicit approval.
- Use the local Supabase Docker environment for database testing.
- Never expose credentials or secret keys.
- Complete changes in manageable stages.
- Always provide a local visual preview of interface changes for my approval.
- Run relevant regression tests and production builds after changes.
- Create Git checkpoints for approved development stages.
- Do not invent simulator settings, benchmark lap times or verified information.
- Communicate in plain English.

## Product direction

ExOPITWALL should prioritise race preparation over manually recording every racing result. Console users should receive meaningful benefits without excessive data entry. Automatic telemetry and detailed results tracking can be reconsidered for future PC support.

## Working in this repository

## Usage efficiency

- Always use the lowest capable model and reasoning level. Use Instant or the lowest reasoning level wherever supported.
- Escalate only when complexity, security or database work requires it. Automatically return to the lower model afterwards if supported; otherwise advise Sean when to switch.
- Avoid unnecessary file scans, repeated work, unrelated changes and lengthy reports.
- Run focused tests during development and full regression tests at phase checkpoints.
- Never compromise security or functionality to reduce usage.

## Design and quality

- Maintain the existing ExOPITWALL theme, colours and branding.
- Ensure professional alignment, typography and spacing.
- Prioritise mobile usability and reduce unnecessary scrolling.
- Reuse existing components and styling.
- Use the existing localhost:5174 preview rather than creating additional preview websites.
- Visually inspect desktop and mobile changes before requesting approval.

## Button feedback and regression prevention

- Every interactive control must give appropriate feedback: save confirmation or error; delete confirmation and result; refresh loading and completion; edit visible editing state and automatic scroll; copy clipboard confirmation; submit processing and result; navigation active highlighting; expand/collapse visible state; and restricted actions a clear explanation. Avoid routine popup notifications.
- Never remove unrelated approved functionality. Test affected existing features alongside new work, including rendered dropdowns and button interactions.
- Test guest, BASIC, PRO and authorised staff states where relevant. For subscription features, test expiry, downgrade and access bypass attempts.
- Never claim full functionality while required database migrations or integration tests remain pending. Preserve records, privacy and security safeguards.

Follow [the approved roadmap](DEVELOPMENT-ROADMAP.md) for phase numbering and scope. The README contains an older plan. Wait for Sean's approval before starting Phase 1.

Check the branch and working tree before editing. Preserve unrelated local changes. Use npm.cmd run dev for local previews. After application changes, run relevant checks including

- `npx.cmd --yes --package=node@24 node --test`
- `npm.cmd run build`

Report results and any checks you could not run. A local production build does not authorise deployment.

## Existing project instructions

- Follow [Team Hub Stage 1](TEAM-HUB-STAGE1.md), [the follow-up](TEAM-HUB-FOLLOWUP.md) and [team capacity guidance](TEAM-CAPACITY.md) for team work. Run the isolated Team Hub fixture only in a new empty local Docker database named with the prefix `exo_team_test_`. Keep capacity tests isolated and preserve rollback safeguards. The capacity migration has passed local testing and awaits separate production approval.
- Follow [Race Strategy PRO](RACE-STRATEGY-PRO.md) and [its follow-up](RACE-STRATEGY-PRO-FOLLOWUP.md) for entitlement checks and installation order. Deny premium access if entitlement cannot be confirmed. Preserve server-side checks.
- Keep Setup Garage free on the hosted service. Preserve GPLv3 and third-party notices. Follow the [README](README.md) and [commercial release checklist](COMMERCIAL-RELEASE.md) for any approved release, including corresponding source, the exact published revision in VITE_SOURCE_REVISION and signed-out link checks. Never put secrets in Vite variables.
