# Work-package briefs

Order of execution (each package has a brief here; module briefs live in `../modules/_briefs/`):

1. Modules wave 1-3 (`../modules/_briefs/*.md`)
2. Design systems: `ui-web.md`, `ui-native.md`
3. Web shell: `web-shell.md` (depends on ui-web and all modules)
4. Web surfaces (parallel, depend on web shell): `web-auth-onboarding.md`, `web-public.md`, `web-customer.md`, `web-dashboard-company.md`, `web-dashboard-catalog.md`, `web-dashboard-sales.md`, `web-dashboard-finance.md`, `web-dashboard-growth.md`, `web-admin.md`
5. Mobile: `mobile-shell.md` then `mobile-customer.md`, `mobile-business.md` (parallel)
6. Platform services: `edge-functions.md`, `seed.md`
7. Documentation: `docs.md`
8. Verification: `e2e.md` (Playwright journeys, Lighthouse, accessibility, visual regression, Maestro flows)
