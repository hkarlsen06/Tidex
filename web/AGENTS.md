# web/

The web app at https://app.tidex.no, for Android users and desktop browsers. It has the iOS app's features except Siri, widgets and Live Activities, and talks to the same Convex backend through `useQuery`, `useMutation` and `useAction` only.

`web/` is its own package with its own `bun.lock`, outside the root workspaces.

## Install and run

- Install with `./scripts/install`, never plain `bun install`. Motion+ comes from a private registry, and the script loads its token from the owner's secrets folder into `MOTION_TOKEN`. The token must never reach `package.json`, `bun.lock` or any committed file.
- `bun run dev` serves against dev Convex (`http://127.0.0.1:3210`) and the dev Clerk instance from `.env.development`.
- `bun run typecheck`, `bun run test` (bun unit tests in `src/`) and `bun run build` must pass.

## Tests

- `bun run e2e` runs every journey at phone (360), tablet (820) and desktop (1440) widths; add `e2e/<spec>.ts` to run one spec. Each run starts its own Convex backend with `e2e/backend.ts`, copied from a template that is rebuilt when `backend/convex` changes, and deletes it afterwards. Tests leave their rows in it and never touch the shared dev backend.
- Tests sign in with tokens that only that backend trusts and make no Clerk users. The run builds the app with `E2E_AUTH=1`, which swaps `@clerk/react` for `e2e/browser/clerk.tsx`. The signing key is `e2e-jwt-key.json` beside `clerk-dev.env` in the owner's secrets folder, and the first run makes it.
- Tag a test `@clerk` when it needs Clerk itself: signing up or in on the screens, passwords, ended sessions, or a Clerk lookup such as inviting a friend by email. Tag a journey that starts signed out and signs in midway too, because a token sign-in in a tab where Log in already loaded Clerk can hang that tab. Tagged tests make dev Clerk users, delete them afterwards, and run in the `-clerk` projects one at a time per width, because the dev Clerk instance rate-limits. The swapped-in `@clerk/react` throws when a test tries to change the Clerk user.
- `vite.config.ts` refuses `E2E_AUTH=1` with `--mode production`, and fails any other build whose output contains `tidex_e2e_token`.
- `E2E_SHARED_BACKEND=1` runs everything against the shared dev backend with real Clerk, where tests also delete their Tidex accounts; use `--workers=2` at most there. `E2E_SHOTS=1` saves screenshots to `e2e/screenshots/`.
- Phone sheets slide in. Wait for their animations to finish before clicking inside them, or the click lands on the backdrop and closes the sheet.

## Rules the code can't show

- Pay figures come only from the shared engine, `@payroll` (`backend/convex/lib/shared/payroll`), which `ios/TidexAppTests/PayEngineVectorTests` locks to the Swift code. Never write pay math in `web/`.
- Copy comes from the iOS catalog (`ios/Resources/Localization/App/Localizable.xcstrings`) through `t()`, under the key the iOS screen uses. Web-only copy goes in `src/i18n/Web.xcstrings` with `web.` keys, in English and Norwegian Bokmål at least.
- Two panes side by side start at 1024 px (`useIsSplit`), not at 768 px, where the sidebar leaves too little room.
- The iOS app is the spec. When the web and iOS differ, match iOS unless the browser can't do it.
- `@ui-sdk/core` carries a patch in `patches/` that stops phone sheets from closing themselves after a resize. bun applies it only to the pinned version, so an upgrade drops it without a warning. On an upgrade, re-create it with `bun patch @ui-sdk/core` or delete it if upstream fixed the race, then run `e2e/sheet.spec.ts`.

## Deploy

Deploys wait until Hjalmar asks for them. A push to `main` does not deploy the web app. Deploy the backend first (`cd backend && bun run deploy`), then run `./scripts/deploy`, which builds with `.env.production` and uploads `dist/` to the Cloudflare Pages project `tidex-app` with `wrangler pages deploy`. `tidex-app` is a classic Pages project with the custom domain `app.tidex.no`; don't recreate it, because current Wrangler creates a Worker unless told otherwise.
