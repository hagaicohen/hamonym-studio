# GIT-RECOVERY-02 manual acceptance

Use the existing assigned test records. Substitute actual assigned IDs or public slugs in parameterized routes.
The local gateway allows selected reads and sign-in. Publication, payment callbacks and business writes are blocked.
Some screens call API routes outside the allowlist and may show unavailable data.

## Entry points

### Public and account

- [/](http://localhost:4200/)
- [/campaigns/discover](http://localhost:4200/campaigns/discover)
- [/login](http://localhost:4200/login)
- [/register](http://localhost:4200/register)
- [/reset-password](http://localhost:4200/reset-password)
- [/welcome](http://localhost:4200/welcome)
- [/onboarding](http://localhost:4200/onboarding)
- [/organization-registration](http://localhost:4200/organization-registration)
- [/my-donations](http://localhost:4200/my-donations)
- [/accept-invite](http://localhost:4200/accept-invite)

### Organization and campaign management

- [/ambassadors](http://localhost:4200/ambassadors)
- [/dashboard](http://localhost:4200/dashboard)
- [/registrations](http://localhost:4200/registrations)
- [/settings](http://localhost:4200/settings)
- [/donations](http://localhost:4200/donations)
- [/donors](http://localhost:4200/donors)
- [/reports](http://localhost:4200/reports)
- [/campaigns/create/simple-studio](http://localhost:4200/campaigns/create/simple-studio)
- [/campaigns/create](http://localhost:4200/campaigns/create)
- [/campaigns/create/classic](http://localhost:4200/campaigns/create/classic)
- [/campaigns/create/studio](http://localhost:4200/campaigns/create/studio)
- [/campaigns/create/ai](http://localhost:4200/campaigns/create/ai)
- [/partners/create/ai](http://localhost:4200/partners/create/ai)
- [/campaigns](http://localhost:4200/campaigns)
- [/partners](http://localhost:4200/partners)
- [/entities](http://localhost:4200/entities)

### Platform

- [/platform/portal/preview](http://localhost:4200/platform/portal/preview)
- [/platform/portal/preview/campaigns](http://localhost:4200/platform/portal/preview/campaigns)
- [/platform](http://localhost:4200/platform)
- [/platform/organizations](http://localhost:4200/platform/organizations)
- [/platform/partners](http://localhost:4200/platform/partners)
- [/platform/portal/historical-campaigns](http://localhost:4200/platform/portal/historical-campaigns)
- [/platform/portal/template-sample](http://localhost:4200/platform/portal/template-sample)
- [/platform/portal](http://localhost:4200/platform/portal)
- [/platform/campaigns](http://localhost:4200/platform/campaigns)
- [/platform/category-suggestions](http://localhost:4200/platform/category-suggestions)
- [/platform/users](http://localhost:4200/platform/users)
- [/platform/donations](http://localhost:4200/platform/donations)
- [/platform/collection-ops](http://localhost:4200/platform/collection-ops)
- [/platform/billing-ops](http://localhost:4200/platform/billing-ops)
- [/platform/finance](http://localhost:4200/platform/finance)
- [/platform/tasks](http://localhost:4200/platform/tasks)
- [/platform/business-reports](http://localhost:4200/platform/business-reports)
- [/platform/settings/categories](http://localhost:4200/platform/settings/categories)
- [/platform/audit](http://localhost:4200/platform/audit)
- [/platform/tools/portal](http://localhost:4200/platform/tools/portal)
- [/platform/developer-tools](http://localhost:4200/platform/developer-tools)
- [/platform/settings](http://localhost:4200/platform/settings)

### Routes that need a record ID or slug

- `/campaigns/:id/ambassador-studio`
- `/campaigns/:id/simple-studio`
- `/campaigns/:id/edit`
- `/campaigns/:id/classic`
- `/campaigns/:id/studio`
- `/partners/:id/builder`
- `/partners/:id/details`
- `/campaign-partners/:id/builder`
- `/partners/:id/view`
- `/campaigns/:slug/success`
- `/receipts/:id`
- `/historical-studio/:id`
- `/archive/:slug`
- `/archive-preview/:id/v2`
- `/archive-preview/:id`
- `/settings/entities/:id`
- `/platform/organizations/:id`
- `/platform/billing-setup/:entityId`
- `/campaigns/:slug`
- `/campaigns/:slug/:ambassadorSlug`
- `/campaigns/:id/dashboard`
- `/campaigns/:id/ambassadors`
- `/campaigns/:id/updates`
- `/campaigns/:id/rewards`
- `/campaigns/:id/sponsors`
- `/campaigns/:id/registration`
- `/campaigns/:id/registrations`
- `/campaigns/:id/donation`
- `/campaigns/:id/settings`
- `/campaigns/:id/visibility`
- `/campaigns/:id/donations`
- `/campaigns/:id/donors`
- `/campaigns/:id/reports`

## Role verification

| Role | Credentials available in this session | Manual check |
| --- | --- | --- |
| Super Admin | Unavailable. HIST-10A was verified previously for Archive V2 only. | Open the portal and permitted private draft. Compare with a regular account. |
| Organization manager | Unavailable | Read assigned organization and campaigns. Confirm unrelated organization access is denied. |
| Campaign manager | Unavailable | Read assigned campaign and verify access to another campaign is denied. |
| Ambassador | Unavailable | Read the assigned ambassador workspace. Verify access to a different ambassador workspace is denied. |
| Donor | Unavailable | Check own donations and verify another donor?s receipts are inaccessible. |
| Finance operator | Unavailable | Read assigned billing and collection screens. Verify scope with a non-finance account. |

Previous real Archive V2 results were anonymous 401, successful HIST-10A login and draft read 200, and a blocked write through the acceptance proxy (404). The 13 rerun logic/API tests use controlled test inputs and establish no live role permissions.

## Verification on 5 December 2026

- Angular acceptance compilation and development-server compilation succeeded with Angular template warnings. The 13 archive and portal logic/API tests and 34 proxy policy assertions passed.
- HTTP on 4200 served the acceptance app with the configured CSP. Portal home and campaign discovery APIs returned 200 after restoring certificate trust.
- Anonymous reads of the local catalogue, local portal draft, remote Archive V2 draft, own donations and billing periods returned 401.
- The gateway returned 404 for the payment return route, donation creation, portal publication and an archive draft write.
- Angular and the catalogue listen on loopback ports 4200 and 4201. These checks covered HTTP and policy only. Real-account role verification remains pending.

## Integration evidence

The original 44-path inventory was unavailable. A fresh comparison against the original working tree and `c057ab1e`, limited to upstream overlaps and ignoring line endings and terminal whitespace, found 63 divergent paths. The acceptance checkout preserves 42 upstream versions, one source version and 20 combined versions. This comparison does not identify the exact historical set of 44.

The acceptance backend keeps the canonical ILS-equivalent calculations from the base. Migration 087 defines `donations.amount_ils`, `currency`, exchange-rate fields and their constraints. A read-only connection to the target database was unavailable. The SQL file establishes the expected schema and the deployed schema still requires a metadata check.

## Restart and rollback

From the acceptance checkout, start `node tools/hist11a/catalog-server.cjs` with `HAMONYM_LOCAL_PORTAL_PUBLISH=0`. Start Angular with `HAMONYM_ACCEPTANCE_READ_ONLY=1` and `ng serve --configuration acceptance --port 4200`. Both services bind to loopback. This Windows runtime needs the Windows trusted root certificates supplied to both Node processes through `NODE_EXTRA_CA_CERTS`. The machine-local PEM is under the ignored output directory `dist/acceptance-windows-roots.pem`. Keep TLS verification enabled.

For rollback, stop the acceptance Angular and catalogue processes on 4200 and 4201. Resume the original checkout at `C:/DEV/HamonymStudio/hamonym-app` on `integration/studio-frontend-20261125` with its existing serve and proxy settings. Keep the original working tree changes and the acceptance checkout intact.

### Local inputs

The acceptance startup script creates the ignored Angular acceptance environment file if missing. Run the startup script before invoking a standalone acceptance build on a fresh checkout. The historical catalogue, protected media, portal draft and reviewed owner metadata are local acceptance inputs.
