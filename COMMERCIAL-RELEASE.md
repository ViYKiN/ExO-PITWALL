# Commercial release checklist — 27 December 2026

## Agreed direction
- Keep Setup Garage integrated in the current website and free to use.
- Retain the Race Element converter and original copyright, GPL and MIT notices.
- Keep the combined distributed app GPL v3; do not claim exclusive rights over the converter or restrict recipients' GPL rights.
- Optional future subscriptions pay for the official hosted service, not exclusive ownership of GPL code. Pricing and entitlements are not yet approved.
- No billing, access restrictions, database changes or deployment in this preparation update.

## Before any paid launch
- [ ] Confirm complete corresponding source for each distributed build, including root build files, locked dependencies, scripts and all applicable notices. The source audit archive omitted root build configuration and index.html; check the actual repository.
- [ ] Publish and retain the exact release commit; build with VITE_SOURCE_REVISION set to that commit and confirm anonymous access to both links. The fallback link is only a development pointer, not proof of exact corresponding source.
- [ ] Verify all original and modified GPL notices, other dependency notices and asset licences; keep third-party non-GPL terms visible where required.
- [ ] Replace spreadsheet-derived benchmark values with independently provided data with documented permission; no inherited fallback. Preserve permission records privately.
- [ ] Verify simulator terms and permitted use of fuel capacity data, vehicle/track references and assets.
- [ ] Confirm commercially permitted hosting, Supabase and Discord usage; review any platform-specific payment requirements.
- [ ] Design and test server-enforced paid hosted entitlements while preserving free Setup Garage. Approve pricing, benefits and payment provider before implementation.
- [ ] Prepare and review UK consumer/subscription terms, cancellation, refunds, privacy and data protection; obtain appropriate legal review.
- [ ] Test the app, conversion accuracy, security, billing and cancellation before launch.

This checklist reflects the agreed development direction, not legal clearance. GPL reference: https://www.gnu.org/licenses/gpl-3.0.html
