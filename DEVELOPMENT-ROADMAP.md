# ExOPITWALL V5 development roadmap

Phases 1–7 are approved on branch v5-development. Phase 7 is approved for a local checkpoint on 30 December 2026. No release or hosted database change is approved.

## Product direction

ExOPITWALL should prioritise race preparation over manually recording every racing result. Console users should receive meaningful benefits without excessive data entry. Automatic telemetry and detailed results tracking can be reconsidered for future PC support.

## Approved development roadmap

### Phase 1 — Navigation (complete)

Approved by Sean on 29 December 2026.

- Persistent mobile bottom navigation: Dashboard, Records, Strategy, Teams and More.
- More must provide access to all other available categories.
- Align desktop sidebar icons and text consistently.
- Preserve membership restrictions and staff permissions.

### Phase 2 — Driver Records (complete)

Sean approved Driver Records, the site-wide mobile layout audit and the compact Supported Simulators cards on 29 December 2026.

- Combine Personal Bests and Driver Journal into one category with separate tabs.
- Retain all existing records.
- Make journal entries optional and useful for recording progress, difficulties and improvements.
- Compact expandable session history.
- Eligible faster journal laps automatically update personal bests without duplicate entry.
- Add Lap Record button must automatically scroll to the entry form.
- Provide clear action and save notifications.
- Rename Export Backup to Create Backup.
- Rename Import Backup to Upload Backup.
- Explain both backup functions.

### Phase 3 — Leaderboards and Performance (complete)

Approved by Sean on 29 December 2026.

- Fix missing leaderboard profile pictures while preserving privacy.
- Add refresh loading, success and failure feedback.
- Base Pace Rating on eligible Personal Best records only.
- Explain how performance ratings are calculated and where information comes from.
- Hide unnecessary manual race statistics from the console-focused experience without deleting existing data.
- Sean will supply genuine benchmark lap times separately.

### Phase 4 — Driver Identity and Community (complete)

Approved by Sean on 29 December 2026. Server-side identity locking, private support tickets, authorised Admin Panel changes and audit history were verified locally.
- Require a genuine first initial and surname, for example S.Phillips.
- Do not collect the full first name unnecessarily.
- Require gamertags for selected gaming platforms.
- Lock these identities after confirmation using server-side enforcement.
- Existing members must confirm their identities.
- Identity changes require a support ticket and authorised staff intervention.
- Preserve an audit trail.
- Do not describe self-declared identities as independently verified.
- Display a community welcome popup to every visitor once per browsing session.

Popup title: Honesty. Accuracy. Fairness.

ExOPITWALL is built around a community of drivers who share a passion for sim racing, regardless of experience or ability.

Please ensure the information you provide, including your driver identity, lap times and racing data, is honest and as accurate as possible.

Accurate information helps keep our leaderboards fair, improves the reliability of our tools and allows everyone to get the most out of ExOPITWALL.

Protecting our community:
We want honest and respectful members to feel welcome, supported and confident that their achievements are valued.

Display the following smaller warning in red:
To protect those members, ExOPITWALL staff take cheating, deliberate dishonesty and repeated disruptive behaviour seriously and will issue appropriate punishments where necessary.

Confirmation button: Understood — Continue.

### Phase 5 — Hardware and Account (complete)

Approved by Sean for a local checkpoint on 30 December 2026. Includes the account and hardware changes, plus the approved self-reported Personal Best platform work.
- Add Controller as a hardware option.
- Research and verify adjustable ACC console controller settings.
- Verify wheelbase settings against manufacturer documentation, accounting for model and platform differences.
- Organise settings into collapsed expandable dropdown sections.
- Retain saved settings and custom entries.
- Remove the Account Settings navigation tab.
- Place Delete Account in red beneath Sign Out.
- Preserve all existing account deletion safeguards.

### Phase 6 — PRO Setup Comparison (complete)

Approved by Sean on 30 December 2026. The existing uploaded Setup Garage files can be compared under the existing individual PRO entitlement; standard viewing and uploads remain free.
- Compare saved setups side by side.
- Highlight differences.
- Include an option to show differences only.
- Prevent misleading comparisons between incompatible setups.

### Phase 7 — PRO Race Coach (complete)

Approved by Sean on 30 December 2026. The local implementation uses a scripted knowledge bank with 360 distinct topic and situation responses, individual PRO gating, private reports, staff review and Driver Journal saving. Its database migration has passed a local rollback fixture and remains unapplied to the hosted database.
- Build a rule-based coaching system without requiring an external AI service.
- Support natural-language questions using predefined, reviewed answers.
- Cover driving techniques, braking, cornering, consistency, car handling, tyres, setups, circuits and race preparation.
- Build an extensive initial knowledge base, aiming for approximately 310 distinct useful answers.
- Never fabricate an answer when a reliable match cannot be found.
- Allow members to report unanswered or unhelpful questions.
- Allow staff to review and expand the knowledge base.
- Allow useful coaching responses to be saved in the Driver Journal.

### Approved V5 follow-up — awaiting review

- Complete documented manufacturer and platform model catalogues, platform-specific controller choices, and safe custom and historical hardware records.
- Keep overall Pace Rating, its explanation, eligible public badge and leaderboards in BASIC.
- Reserve circuit analysis, exact next-rating targets, rating distribution, circuit strengths, full benchmarks and contextual Race Coach links for individual PRO members.
- Update the membership comparison while preserving pricing and team capacity.
- Retain the uncommitted Hardware, identity and Driver Journal corrections from the preceding regression review.

### Approved V5 corrections — awaiting review

- Put Setup Viewer and PRO Setup Comparison in top tabs. Retain uploaded packs and local selections across tab changes.
- Base Performance overview, Pace Rating and PRO analysis only on eligible Personal Bests. Remove Journal based Pace History; Driver Journal remains optional and its saved data remains intact.
- Put hardware platform ahead of manufacturer/model. Provide PS5, Xbox and complete catalogue filters, including historical Logitech and Thrustmaster gear and belt models, while rejecting incompatible console combinations. Preserve custom and historical profiles and backup compatibility.
- Show registration and PRO locks separately. Open the existing Membership content in a closable overlay for premium access, retaining the current page and its unsaved state. Dedicated Membership navigation remains available; entitlement checks remain authoritative.
- Verify rendered filters, guest/BASIC/PRO access, modal state retention, desktop/mobile layouts, focused tests and one production build before approval.

### Approved V5 follow-up corrections — local review pending

- Restored signed-out Driver Journal rendering and checked guest, BASIC and PRO navigation without changing saved sessions.
- Removed the Race Coach Standard return, retained its individual PRO gate and Membership modal, and applied the existing cyan accent.
- Added compatible steering wheel and pedal selections, preserved custom and historical hardware records, renamed the displayed Fanatec FF and ACC Gain controls, added collapsed view settings, and repaired custom-setting editing and hardware form feedback. Hardware compatibility remains subject to the linked manufacturer guidance and the selected console.
- Added permanent button feedback and regression rules to `AGENTS.md`, updated membership limits and downgrade explanations, and replaced the favicon with ExO browser and mobile icons.
- Added local Team Hub migration and rollback fixture for one total BASIC membership or two total PRO memberships, including ownership, capacity, seven-day downgrade grace, access suspension, renewal and eligible ownership transfer. The migration passed isolated rollback and concurrent admission checks; it remains unapplied to the hosted database.
- Added provisional dry ACC verification-threshold suggestions from existing ALIEN cutoffs. Staff must review and save each suggestion; manual limits and verification decisions remain authoritative.
- The new Team Hub migration and its dependencies require release installation-order review and hosted integration tests with real accounts, permissions, invitations, expiry and renewal. No hosted migration has been applied.
- Current production build and 112 local Node 26 tests pass. One existing private-ticket test harness requires Node 24 TypeScript transform support; the Node 24 package launcher was unavailable in this environment. The local database fixtures and rendered desktop/mobile previews passed. Verified ACC console numeric ranges and a complete rendered audit of every website control remain release review items; unverified values were not invented. Final approval remains pending.

### Approved Setup Comparison and isolated preview checkpoint — 30 December 2026

- Sean approved the converted Setup Comparison data, then approved the separate Setup A/B visual design and the four-wheel 2×2 layout. Wheel groups stack on mobile. The two ACC files in `tests-setups/` are local-only and ignored by Git.
- The focused comparison checks passed against both supplied ACC files; the production build passed. The existing `localhost:5174` preview returned HTTP 200. Browser automation was unavailable, so the visual acceptance above is Sean's manual review.
- The local preview uses the isolated Supabase Auth and REST services through `scripts/local-v5-preview-proxy.mjs`. Its CORS headers permit `localhost:5174` and `127.0.0.1:5174`; external Edge functions stay disabled unless explicitly configured. `VITE_LOCAL_TEST` displays the local-only banner. `.env.local`, test credentials and `tests-setups/` stay outside Git.
- Isolated database permission repair, for reproducibility: the PostgREST `authenticator` role inherits `anon`, `authenticated` and `service_role`, and has `USAGE` on `public`. The `authenticated` role can execute `public.exo_team_state()` and `public.exo_team_detail(uuid)` but cannot directly `SELECT` `public.exo_teams` or `public.exo_team_members`; `service_role` retains its required access. Verify these grants on the isolated clone after migrations before testing Team Hub. Do not copy test role grants into a hosted migration without a separate permissions review.
- Test-only leaderboard fixture in isolated database `exo_team_test_v5_app_1230`: `lap_verification_thresholds` has `Assetto Corsa Competizione / GT3 / Brands Hatch / Dry / 82200 ms`. This value supports local leaderboard eligibility checks only; it is not an approved production verification threshold and must not be migrated to hosted data.

### Concise final release checklist

- [ ] Review dependency order and apply all approved V5 hosted migrations, including identity, leaderboard/platform, Team Hub ownership and membership, public pace badge, Race Coach and private support/reporting changes. Take a backup and preserve accounts, records, verification and permissions.
- [ ] Verify RLS, direct database requests, identity lock, staff ticket authorization, PRO gates, team limits and private data access with guest, BASIC, PRO and staff accounts.
- [ ] Run hosted integration checks for existing records, Personal Bests, leaderboards, backups, Team Hub, support tickets, Race Coach and Setup Garage; review real console conversions and mobile layouts.
- [ ] Configure and verify Discord role sync, schedule, permission scope, failure handling and live integration without using the isolated preview credentials.
- [ ] Complete source/licensing and commercial checks, set the exact `VITE_SOURCE_REVISION`, verify signed-out links, run release regression and production build, then seek approval for push and deployment.

### Final release preparation — pending

- Review and approve the Hardware Garage catalogue, BASIC/PRO Performance split and updated membership comparison. Install the public Pace Rating badge migration only during approved release preparation; it exposes ratings only for published profiles with leaderboard sharing enabled.
- Apply the Phase 4 driver identity migration to the hosted database only during approved deployment preparation, then verify profile loading, identity locking and authorised support changes.
- Apply the self-reported Personal Best platform migration after the existing leaderboard and member access migrations; verify reported and evidence platforms remain separate.
- Apply the Phase 7 Race Coach knowledge bank and private report migration only during approved release preparation; verify individual PRO access, report privacy and authorised staff review on the hosted service.
- Confirm the installation order of all pending migrations and preserve existing accounts, records, verification decisions and permissions.
- Run hosted integration checks with existing accounts, saved records, verification decisions, private support tickets, leaderboard visibility, PRO entitlements and Race Coach reporting. Keep production data intact.
- Complete the approved release checklist, including source revision, signed-out links and deployment checks, before any push or deployment.

## Existing verification

At the Phase 6 checkpoint, 97 regression tests passed. Phase 7 passed four focused tests, the local Race Coach SQL rollback fixture and a production build. Desktop and mobile layouts were visually inspected. These checks were completed before Phase 7 approval and were not repeated for this checkpoint.

Test commands:
- npx.cmd --yes --package=node@24 node --test
- npm.cmd run build
