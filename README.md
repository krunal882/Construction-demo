# SiteTrack

SiteTrack is a multi-tenant construction management app for planning projects, coordinating site work, managing contractor invoices and shared stock, and tracking project budgets.

## Quick start

Use Docker with Compose from the repository root.

```sh
cp .env.docker.example .env.docker
```

Set `JWT_SECRET` in `.env.docker` to a fresh random secret of at least 32 characters. Set `SEED_PASSWORD` to a development password with 12 or more characters, an uppercase letter, a lowercase letter, and a digit. Keep it within 72 UTF-8 bytes.

```sh
docker compose --env-file .env.docker -f docker-compose.yml -f docker-compose.dev.yml up -d --build --wait
docker compose --env-file .env.docker -f docker-compose.yml -f docker-compose.dev.yml exec api npm run seed
```

Open SiteTrack at [http://localhost:5173](http://localhost:5173). Check the API and MongoDB at [http://localhost:5173/api/health](http://localhost:5173/api/health). Sign in with a demo email below and the `SEED_PASSWORD` you chose.

### Run Node.js on the host

Use Node.js 24 LTS, npm 11, and Docker with Compose. Run these PowerShell commands from the root. Keep existing local environment files.

```powershell
npm ci
if (!(Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
if (!(Test-Path client/.env)) { Copy-Item client/.env.example client/.env }
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set `JWT_SECRET` in `server/.env` to the generated value and set `SEED_PASSWORD` as described above.

```powershell
docker compose up -d --wait
npm run seed
npm run dev
```

### Environment and storage

| Variable                                | Purpose                                                                                                                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MONGODB_URI`                           | MongoDB connection string with the replica set. The host setup defaults to a local `rs0` instance on port 27018. Compose configures the API connection itself. |
| `FRONTEND_ORIGIN`                       | Exact browser origin including scheme and port. Defaults to `http://localhost:5173` in the examples.                                                           |
| `JWT_SECRET`, `JWT_EXPIRES_IN_SECONDS`  | Signing secret and session expiry. The default lifetime is eight hours.                                                                                        |
| `SEED_PASSWORD`                         | Password assigned to newly created demo accounts. Keep it in the local environment file.                                                                       |
| `UPLOAD_DIR`, `MAX_UPLOAD_SIZE`         | Private upload directory, defaulting to `.uploads` relative to the server process, and a per-file size limit of up to 10 MiB.                                  |
| `VITE_API_BASE_URL`, `API_PROXY_TARGET` | Browser API base path (default `/api`) and Vite development proxy target (default `http://localhost:4000`).                                                    |
| `TRUSTED_PROXY_IPS`                     | Optional comma-separated IPs of reverse proxies you operate, used for per-client sign-in limits.                                                               |

The development stack binds published ports to loopback. MongoDB and uploads use separate named volumes. Run `down` with the same Compose flags to stop the stack and retain both. For a parallel stack, use a different Compose project name and change the web, API, and MongoDB ports along with `FRONTEND_ORIGIN`.

For a manual deployment, serve `client/dist` over HTTPS with SPA fallback and proxy `/api` to Express, including WebSocket upgrades at `/api/socket.io`. Set `NODE_ENV=production`, the public HTTPS `FRONTEND_ORIGIN`, and a private persistent `UPLOAD_DIR`. If Express sits behind a reverse proxy, set `TRUSTED_PROXY_IPS` to its exact proxy addresses and configure the edge proxy to replace incoming `X-Forwarded-For`.

## Demo accounts and data

| Role               | Demo email                          | Scope                                                                                                         |
| ------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Super Admin        | `superadmin@example.com`            | Manages organizations and users, and reads project and financial data globally.                               |
| Organization Admin | `admin.northfield@example.com`      | Manages users, projects, inventory, approvals, and finance within one organization.                           |
| Project Manager    | `manager.northfield@example.com`    | Manages work, approvals, and financial operations for assigned projects.                                      |
| Site Engineer      | `engineer.northfield@example.com`   | Works on assigned projects and tasks, submits milestones and material requests, and sees operational metrics. |
| Contractor         | `contractor.northfield@example.com` | Works on directly assigned tasks, submits own progress and invoices, and views own payments and attachments.  |

Replace `northfield` with `summit` or `cedarstone` to sign in to another demo organization. Use `engineer2.northfield@example.com` for the second inventory demo session.

A fresh seed creates **3 organizations, 38 users, 10 projects, 100 tasks, 22 contractor profiles, 55 materials, and 53 approvals**. It also includes 30 phases, 39 milestones, 20 task comments, 22 contractor assignments, 19 progress entries, 19 invoices, 22 material requests, 89 inventory movements, 29 expenses, 3 payments, and 23 downloadable documents. Repeating the seed inserts missing fixtures and preserves existing records, account passwords, and file references.

- **Northfield Residential Complex** has active project work and a partially paid contractor invoice.
- **Birch Park Townhomes** approaches its budget, and **Harbor View Clinic** shows an overrun.
- **Riverside Community Hall** has a mobilization assignment, progress report, and a pending invoice.
- Every demo project has a site logistics PDF. Selected tasks and pending invoices also have attachments.

## Architecture

- `client/` is a React, Vite, and strict TypeScript SPA. React Router handles navigation, Axios calls the API, and TanStack Query manages fetched data. Material UI, Emotion, DataGrid Community, and selected Tailwind utilities provide the interface. dnd-kit handles the Kanban board and Recharts renders dashboard charts.
- `server/` is an Express TypeScript API with Zod validation and Mongoose models. Routes apply session checks and role rules before controllers call scoped queries or workflow services. Socket.IO shares the HTTP listener. The integration tests import the Express application factory.
- MongoDB holds the shared data and audit history. A replica set supports transactions, and indexed tenant, project, status, and date fields support server-side search, filtering, sorting, and pagination.

## Decisions

- **Tenant isolation and authorization.** One shared MongoDB database keeps setup and operations simple. The API derives `organizationId` from the authenticated database user. Explicit role middleware and resource-level filters enforce project membership, contractor ownership, and Super Admin global access.
- **Sessions.** bcrypt verifies passwords. The API uses a signed HttpOnly, SameSite cookie with Secure enabled in production, and checks the configured Origin on writes. Protected requests reload the current user and organization. Tabs synchronize session changes and use separate query caches per session. A copied JWT remains valid until expiry while its account and organization remain active.
- **Transactions and inventory.** A replica set makes related changes atomic. A conditional stock write reserves units when a request is submitted, holding them while approval is pending. Approval retains the reservation, rejection or cancellation releases it, and consumption reduces both physical and reserved stock. The request, approval, and stock ledger commit together.
- **Repeatable writes and approvals.** Idempotency keys let unchanged submissions retry safely and reject mismatched replays. Materials, invoices, and milestones share approval records with reviewer comments, history, and timestamps. Reviewers cannot decide their own submissions.
- **Task dependencies and conflicts.** A project coordination write serializes related changes inside a transaction before the API checks the dependency graph. A task can only move to Done after its prerequisites are Done. Task writes match the current version and return HTTP 409 for a stale update.
- **Real-time collaboration.** REST owns writes. Socket.IO publishes authorized invalidations after commit. On reconnect, the client authenticates and refetches current data. Kanban moves update optimistically, roll back rejected changes, and refresh. Conflicting edits keep the unsaved draft.
- **Financial integrity.** Money is stored as integer INR paise. Actual expenses include consumed materials at the historical unit cost, recorded contractor payments, and active manual expenses. Outstanding approved invoices are reported separately, and a snapshot keeps both totals consistent during payment. Authorized users can see overruns and record further expenses.
- **Private documents and history.** Multer accepts bounded PDF, JPEG, PNG, and WebP uploads. Extension, MIME type, and file signature must agree. The API stores UUID filenames in private local storage and checks current access on every download. Approved invoice attachments are locked. Activity logs store the actor, action, resource, and time. Notifications cover assignments, deadlines, approvals, and project changes.
- **Established libraries.** Material UI and established libraries handle common UI, validation, fetching, and collaboration concerns so the code can focus on construction workflows.

## Verification

```sh
npm run lint
npm run typecheck
npm run build
npm test
```

Vitest starts an isolated MongoDB replica set. The first run downloads a MongoDB binary unless `MONGOMS_SYSTEM_BINARY` points to a compatible local executable.

For browser checks, run the seeded app. Install Chromium with `npx playwright-core install chromium` or set `SITETRACK_CHROMIUM_PATH` to a local Chromium executable. Set `SITETRACK_QA_PASSWORD` to the demo password, and set `SITETRACK_QA_ORIGIN` if the app uses a different origin. Run `npm run test:browser` for cross-tab session switching, delayed responses, and mobile keyboard navigation.

### Concurrent inventory demonstration

Run this test to send simultaneous requests for **70 and 60 units** from engineers on different projects with **100 units** available. It checks for one HTTP 201, one HTTP 409, and exactly one reservation, movement, and approval.

```sh
npm run test -w server -- tests/part3.test.ts -t "prevents over-allocation"
```

To show the workflow in the UI, use the two Northfield engineer accounts in separate browser profiles and select Northfield Residential Complex and Birch Park Townhomes, respectively. On a fresh seed the shared SKU `DEMO-CEMENT-100` starts with 100 physical bags and zero reserved.

## Known limitations

The assignment prioritizes mandatory correctness, data integrity, maintainability, and reproducible local setup. Optional features deferred are offline editing and synchronization, Gantt charts, recurring tasks, custom roles, configurable approval workflows, Redis and multi-server scaling, advanced automatic conflict merging, and automated cloud deployment.

The app targets one server instance. Uploads use local disk and file validation; antivirus scanning is outside scope. Contractor payments record amounts in the ledger without moving real funds. GitHub Actions provides CI for install, lint, type checks, builds, and integration tests. Deployment is manual. [Checks workflow](.github/workflows/checks.yml)
