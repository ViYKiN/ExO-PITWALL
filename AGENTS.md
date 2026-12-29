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

- Use the lowest practical reasoning effort for each task. Prefer lightweight models for routine changes.
- Avoid unnecessary repository-wide scans, repeated tests, lengthy explanations and unrelated code changes.
- Reuse existing components and established patterns.
- Recommend increasing reasoning effort only when complex logic, security, database permissions or difficult debugging require it.
- Keep completion reports concise.
- Do not compromise security, correctness or required regression testing to save usage.

Follow [the approved roadmap](DEVELOPMENT-ROADMAP.md) for phase numbering and scope. The README contains an older plan. Wait for Sean's approval before starting Phase 1.

Check the branch and working tree before editing. Preserve unrelated local changes. Use npm.cmd run dev for local previews. After application changes, run relevant checks including

- `npx.cmd --yes --package=node@24 node --test`
- `npm.cmd run build`

Report results and any checks you could not run. A local production build does not authorise deployment.

## Existing project instructions

- Follow [Team Hub Stage 1](TEAM-HUB-STAGE1.md), [the follow-up](TEAM-HUB-FOLLOWUP.md) and [team capacity guidance](TEAM-CAPACITY.md) for team work. Run the isolated Team Hub fixture only in a new empty local Docker database named with the prefix `exo_team_test_`. Keep capacity tests isolated and preserve rollback safeguards. The capacity migration has passed local testing and awaits separate production approval.
- Follow [Race Strategy PRO](RACE-STRATEGY-PRO.md) and [its follow-up](RACE-STRATEGY-PRO-FOLLOWUP.md) for entitlement checks and installation order. Deny premium access if entitlement cannot be confirmed. Preserve server-side checks.
- Keep Setup Garage free on the hosted service. Preserve GPLv3 and third-party notices. Follow the [README](README.md) and [commercial release checklist](COMMERCIAL-RELEASE.md) for any approved release, including corresponding source, the exact published revision in VITE_SOURCE_REVISION and signed-out link checks. Never put secrets in Vite variables.
