# ACPC 2026 Movement Control — frontend

The TypeScript/Vite frontend for the ACPC movement system: Admin manages people and assignments, Ushers create movement requests, and MC Volunteers mark pickup and completion. It includes the ACPC intro, role login, generated passcode display, emergency alerts and mobile layouts.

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

Use the parent deployment repository with both Git submodules checked out. Build this frontend before starting the backend. The backend serves the compiled `acpc-movement-frontend/dist/` and handles `/api` from the **same origin**.

The browser uses relative `/api/...` URLs, so no API hostname is compiled into the JavaScript. Place the backend behind the deployment's HTTPS reverse proxy and follow the parent/backend setup for persistent data and the initial Admin account. Vite's development server is not the production server.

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
