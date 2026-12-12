# ACPC 2026 Movement Control — frontend

The TypeScript/Vite frontend for the ACPC movement system: Admin manages people and assignments, Ushers create movement requests, and MC Volunteers mark pickup and completion. It includes the ACPC intro, role login, generated passcode display, emergency alerts and mobile layouts. In Team management the admin taps a name to see that person's passcode again, and sets each volunteer's capacity: how many active requests they can be given automatically at once (1 by default, up to 10).

## Requirements and build

Use Node.js 24 and npm. Install the versions recorded in the lockfile:

```sh
npm ci
npm run build
```

The build type-checks the source and writes production assets to `dist/`. No database or private credentials belong in this repository or the frontend build.

## Run locally

The full project uses these sibling directory names:

```text
acpc-movement-backend/
acpc-movement-frontend/
```

For local preview accounts, first build this frontend and start `npm run preview` in the backend directory, then run here:

```sh
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`). The default development API proxy points to backend port **3002**. The backend's local preview seeds Admin `3404`, MC Volunteer `2613`, and Usher `2984`; these are local preview credentials only. Preview data persists between restarts.

To connect to the regular backend on port **3001**, start that backend according to its README and run:

```sh
npm run dev:live
```

`npm run preview` in this frontend repository serves an already-built `dist/` through Vite for local inspection. It is different from the backend's preview command and also proxies `/api` to port 3002 by default.

## Server deployment

Deployment uses only two repositories: this frontend and [ACPC26BE](https://github.com/mosameh2002/ACPC26BE). Clone the backend and follow its README: Docker fetches the pinned frontend commit, builds it and serves the compiled frontend and `/api` from the **same origin**. PostgreSQL runs as a separate persistent service on the server, not another repository.

The browser uses relative `/api/...` URLs, so no API hostname is compiled into the JavaScript. Follow the backend setup for HTTPS, data import, backups and the initial Admin account. Vite's development server is not the production server.

### Hosting on Vercel (optional)

Deploy the backend first, on Vercel or on a server, with its own README and note its HTTPS address. Then import this repository in Vercel (framework preset: Vite) and add these environment variables before deploying:

```text
VITE_API_URL=https://your-backend.vercel.app
VITE_SYNC_SECONDS=10
```

Use the backend's real address, without `/api`. Both values are compiled into the site, so redeploy after changing them. The browser calls the backend directly; do not also proxy `/api` through this project.

`VITE_SYNC_SECONDS` is how often an open dashboard checks for updates (2 to 60, default 2). Vercel's Hobby plan includes one million requests a month: 150 open dashboards use that in under 4 hours at 2 seconds, or about 18 hours at 10 seconds. Your own actions, returning to the page and device notifications still refresh immediately. Leave it unset when the backend runs on your own server.

## Notifications

Each role has an in-app inbox with unread counts. Device notifications require HTTPS, a supported browser and an explicit click on Enable notifications. On iPhone/iPad (16.4+), add the website to the Home Screen from Safari and open that icon before enabling notifications. The interface explains blocked permissions and unsupported browsers; in-app updates remain available.

The service worker receives push messages without caching API data, shows an OS notification and opens the inbox when tapped. Logout unregisters this account's device subscription. Production delivery still needs a real-device check on the deployed HTTPS domain; automated permission and delivery tests use simulations.

## Verification

The repository CI runs `npm ci` and `npm run build` on Node.js 24. Full browser integration tests require the sibling backend, its installed dependencies, and a current frontend build:

```sh
npx playwright install chromium
npm run test:browser
```

On Linux CI, install browser system dependencies with `npx playwright install --with-deps chromium`. On Windows, tests reuse Chrome at its standard Program Files location if present; otherwise they use Playwright Chromium. Set `CHROME_PATH` to explicitly choose another browser executable.

The integration suite starts an isolated backend with a temporary fixture. It does not require a real `data.json`, and verifies that an existing data file remains unchanged (or remains absent).

For responsive checks, start the frontend development server, then run:

```sh
npm run test:responsive
```

Set `ACPC_TEST_URL` if the frontend runs at a different URL. This suite intercepts every API request with local fixtures, checks dashboards and dialogs across seven viewport sizes, and fails on overflow, unreachable dialog actions or browser errors. Both suites write screenshots/reports under the parent `.recovery/verification/` directory.
