# SiteTrack

SiteTrack is a multi-tenant construction management platform for project planning, Kanban tasks, contractor work, shared inventory, approvals, documents, collaboration and project costs.

## Stack and structure

- `client/` contains the React, Vite and TypeScript interface. Material UI and Emotion provide UI controls, MUI DataGrid Community handles server-driven admin lists, and Tailwind handles selected layouts. React Hook Form and Zod validate administration forms. React Router handles navigation, Axios calls the API, React Context holds the signed-in user, TanStack Query manages fetched data, and Lucide supplies icons.
- `server/` contains the Express API, Mongoose models, Zod validation, bcrypt password handling, JWT sessions and integration tests. The HTTP listener lives in `server/src/server.ts`. Tests import the application factory from `server/src/app.ts`.
- The root contains npm workspace scripts, ESLint and Prettier configuration, Docker development services, and GitHub Actions checks.

## Local setup

Use Node.js 24 LTS, npm 11 and Docker with Compose. The root and both workspaces declare Node 24 in `engines`. The development commands check your Node version before starting Vite or the API.

### Windows runtime

Install the [Node.js 24 LTS Windows build](https://nodejs.org/en/download/archive/v24) or use [NVM for Windows](https://github.com/nvm-windows/nvm). With NVM for Windows, select a supported 24.x release. For example, in an elevated PowerShell:

```powershell
nvm install 24.23.0
nvm use 24.23.0
node --version
npm --version
```

Expect `v24.x.x` and `11.x.x`. If PowerShell or your IDE still reports an older version, reopen the terminal and check `where.exe node` and `where.exe npm` for a competing installation on PATH. Node 20.11.0 lacks the version of `crypto.hash` Vite uses. Switching to the supported runtime resolves that startup error.

### Run everything in Docker

Copy `.env.docker.example` to `.env.docker`. Set `JWT_SECRET` to a fresh random value and `SEED_PASSWORD` to a development password. The stack uses Node.js 24 inside the containers. If Node is available on your host, generate a secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.

```sh
docker compose --env-file .env.docker -f docker-compose.yml -f docker-compose.dev.yml up -d --build --wait
docker compose --env-file .env.docker -f docker-compose.yml -f docker-compose.dev.yml exec api npm run seed
```

Open [SiteTrack](http://localhost:5173). Check MongoDB and the proxied API at [localhost:5173/api/health](http://localhost:5173/api/health). The web server proxies REST and Socket.IO to the API container. Source files are mounted for development and dependencies are installed in the Linux image from the workspace lockfile. Rebuild when dependencies or image configuration change.

MongoDB and uploads use separate named volumes. Stop the stack with the same Compose flags and the `down` command to retain both volumes. The API uses a direct replica-set connection inside Compose, while the host can reach the same single-node replica set on its loopback port. For parallel development stacks use a different Compose project name and set all three published ports. Update `FRONTEND_ORIGIN` to match the web URL exactly.

### Run Node.js on the host

Start Docker and run these commands from the repository root in PowerShell. Keep any existing local environment files.

```powershell
npm ci
if (!(Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
if (!(Test-Path client/.env)) { Copy-Item client/.env.example client/.env }
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

In `server/.env`, replace `JWT_SECRET` with the generated value. Set `SEED_PASSWORD` to a local demo password with at least 12 characters, an uppercase letter, a lowercase letter and a digit. Use at most 72 UTF-8 bytes.

```powershell
docker compose up -d --wait
npm run seed
npm run dev
```

Open [SiteTrack](http://localhost:5173). The API health endpoint is available at [localhost:4000/api/health](http://localhost:4000/api/health). The `setup` script is an alias for `npm ci`.

Compose initializes a single-node replica set named `rs0` and waits for a writable primary. It publishes MongoDB on `127.0.0.1:27018` and uses a persistent named volume. The member advertises `localhost:27018` so the host-based API can connect. To use another port on a fresh volume, set `SITETRACK_MONGO_PORT` for Compose and update `MONGODB_URI` to match. This local-development instance uses loopback binding on the host and runs without database authentication. An existing volume retains its replica-set configuration.

## Environment

| File   | Variable                 | Purpose                                                                      |
| ------ | ------------------------ | ---------------------------------------------------------------------------- |
| Server | `NODE_ENV`               | Defaults to development. Production enables Secure cookies.                  |
| Server | `PORT`                   | HTTP listener port, defaults to 4000.                                        |
| Server | `MONGODB_URI`            | MongoDB URI including the database and replica set.                          |
| Server | `JWT_SECRET`             | Secret with at least 32 characters. Generate a random value per environment. |
| Server | `JWT_EXPIRES_IN_SECONDS` | Session lifetime in seconds, defaults to 28800.                              |
| Server | `FRONTEND_ORIGIN`        | Exact frontend origin, including scheme and port when applicable.            |
| Server | `TRUSTED_PROXY_IPS`      | Optional comma-separated IPv4 or IPv6 addresses of trusted reverse proxies.  |
| Server | `SEED_PASSWORD`          | Development-only password for newly seeded accounts.                         |
| Client | `VITE_API_BASE_URL`      | Browser API path, defaults to `/api`.                                        |
| Client | `API_PROXY_TARGET`       | Vite development proxy target, defaults to `http://localhost:4000`.          |

Use the same origin for the frontend and API. Vite proxies `/api` and the Socket.IO upgrade path in development. For production, serve `client/dist` over HTTPS with SPA fallback for frontend routes and reverse-proxy `/api` to the Express server with WebSocket upgrades enabled for `/api/socket.io`. Set `NODE_ENV=production`, set `FRONTEND_ORIGIN` to the public HTTPS origin, and configure a private persistent upload directory before `npm start`. The development stack binds published ports to loopback. If you configured a local environment using the old sample JWT secret, generate a fresh value before starting the API.

For a reverse-proxy deployment, set `TRUSTED_PROXY_IPS` to the proxy addresses as seen by Express so the sign-in limit applies per client. Configure the public-facing proxy to replace incoming `X-Forwarded-For` with the actual client address. Leave the setting empty if Express receives connections directly.

## Commands

| Command             | Purpose                                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm run dev`       | Start the API and Vite development server.                                                                      |
| `npm run seed`      | Insert missing demo accounts, organizations and project fixtures. Existing records and passwords are preserved. |
| `npm run lint`      | Run ESLint.                                                                                                     |
| `npm run typecheck` | Check TypeScript in both workspaces.                                                                            |
| `npm test`          | Run API integration tests against an isolated ephemeral MongoDB replica set.                                    |
| `npm run build`     | Build client and server for production.                                                                         |
| `npm start`         | Run the compiled Express API.                                                                                   |
| `npm run format`    | Format the repository with Prettier.                                                                            |

The tests start their own MongoDB process and never use `MONGODB_URI`. The first run downloads the MongoDB binary unless a compatible local binary is supplied through `MONGOMS_SYSTEM_BINARY`. On Windows, for example, set that variable to the full path of an installed `mongod.exe` before running `npm test`.

The browser regression suite uses a running instance with seeded QA accounts. Install Chromium with `npx playwright-core install chromium`, or point `SITETRACK_CHROMIUM_PATH` to an existing Chromium executable. Set `SITETRACK_QA_PASSWORD` to the isolated instance's seed password and `SITETRACK_QA_ORIGIN` to its browser URL when it differs from `http://localhost:5173`. Run `npm run test:browser` to check cross-tab session changes, delayed unauthorized responses, and keyboard navigation at a mobile viewport.

The [Checks workflow](.github/workflows/checks.yml) runs lint, TypeScript checks, production builds and integration tests on pushes and pull requests. `npm run test -w server -- tests/part6.test.ts` exercises production configuration, a repeat seed in an isolated replica set, inventory and expense reconciliation, and global report scope.

The sign-in route loads independently of the authenticated shell. Project workspaces load when their tabs are opened, and dashboard charts load separately from dashboard metrics. `npm run build -w client` reports the resulting entry and route chunk sizes.

## Demo accounts

All accounts initially use the `SEED_PASSWORD` value from `server/.env`. A fresh demo database contains 3 organizations, 38 users, 10 projects, 30 phases, 39 milestones, 100 tasks and 20 task comments. It also includes 22 contractor profiles, 22 work assignments, 19 progress entries, 19 invoices, 55 materials, 22 material requests, 89 movements and 53 approvals. Re-running the seed preserves existing project fixtures, operational records and account passwords.

Every demo project has a downloadable site logistics brief. The first project in each organization has task inspection checklists, and pending sample invoices have measurement notes. Riverside Community Hall has a mobilization progress report and a pending claim. Planned sites have mobilization assignments and material requests ready for the first work crew.

| Role               | Northfield Construction                                                   | Summit Buildworks                                                 | Cedarstone Infrastructure                                                 |
| ------------------ | ------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Organization Admin | `admin.northfield@example.com`                                            | `admin.summit@example.com`                                        | `admin.cedarstone@example.com`                                            |
| Project Manager    | `manager.northfield@example.com`, `manager2.northfield@example.com`       | `manager.summit@example.com`, `manager2.summit@example.com`       | `manager.cedarstone@example.com`, `manager2.cedarstone@example.com`       |
| Site Engineer      | `engineer.northfield@example.com`, `engineer2.northfield@example.com`     | `engineer.summit@example.com`, `engineer2.summit@example.com`     | `engineer.cedarstone@example.com`, `engineer2.cedarstone@example.com`     |
| Contractor         | `contractor.northfield@example.com`, `contractor2.northfield@example.com` | `contractor.summit@example.com`, `contractor2.summit@example.com` | `contractor.cedarstone@example.com`, `contractor2.cedarstone@example.com` |

Use `superadmin@example.com` for the global Super Admin.

To demonstrate concurrent allocation, sign in as `engineer.northfield@example.com` and `engineer2.northfield@example.com` in separate sessions. Use **Northfield Residential Complex** and **Birch Park Townhomes**, respectively. Submit requests for 70 and 60 bags of SKU **DEMO-CEMENT-100** with distinct idempotency keys. On a fresh database the material starts at 100 physical bags and 0 reserved. One request succeeds, and the other receives HTTP 409. The integration suite runs this scenario with concurrent authenticated requests and checks the material, request, ledger and approval records.

## API

| Method     | Path                            | Purpose                                |
| ---------- | ------------------------------- | -------------------------------------- |
| GET        | `/api/health`                   | MongoDB readiness                      |
| POST       | `/api/auth/login`               | Authenticate and set session cookie    |
| POST       | `/api/auth/logout`              | Clear session cookie                   |
| GET        | `/api/auth/me`                  | Restore the current authenticated user |
| GET, POST  | `/api/organizations`            | List or create organizations           |
| GET, PATCH | `/api/organizations/:id`        | Retrieve or update an organization     |
| PATCH      | `/api/organizations/:id/status` | Activate or deactivate an organization |
| GET, POST  | `/api/users`                    | List or create users                   |
| GET, PATCH | `/api/users/:id`                | Retrieve or update a user              |
| PATCH      | `/api/users/:id/status`         | Activate or deactivate a user          |

Organization and user lists accept `search`, `status` (active or inactive), `page`, `limit` (up to 100), `sort` and `order`. Organizations can sort by `name`, `slug` or `createdAt`. Users can sort by `name`, `email`, `role` or `createdAt` and can filter by `role`. Super Admins can also filter users by `organizationId`. Status endpoints accept a boolean `isActive`.

### Projects and tasks

| Method             | Path                                                                        |
| ------------------ | --------------------------------------------------------------------------- |
| GET, POST          | `/api/projects`                                                             |
| GET, PATCH         | `/api/projects/:id`                                                         |
| GET                | `/api/projects/team-options`                                                |
| GET, PATCH         | `/api/projects/:id/team`                                                    |
| GET, POST          | `/api/projects/:projectId/phases` and `/api/projects/:projectId/milestones` |
| PATCH, DELETE      | `/api/phases/:id`                                                           |
| PATCH              | `/api/milestones/:id`                                                       |
| POST               | `/api/milestones/:id/submit`                                                |
| GET, POST          | `/api/tasks`                                                                |
| GET                | `/api/tasks/assignee-options`                                               |
| GET, PATCH, DELETE | `/api/tasks/:id`                                                            |
| PATCH              | `/api/tasks/:id/status`                                                     |
| GET, POST          | `/api/tasks/:taskId/comments`                                               |

Projects support search by name or location, status, and authorized organization or assigned-user filters. Tasks support search by title and filters for project, phase, milestone, status, priority, assignee and overdue state. Both lists sort and paginate on the server, with limits up to 100. The board pages each status independently and shows its matching task count. Use a card's status selector for keyboard-accessible moves.

Dates accept calendar dates or ISO timestamps. Delayed milestones and overdue tasks are calculated using the current UTC date. Budgets use integer INR minor units (paise). The form accepts rupees, and the API stores paise. Progress is the percentage of project tasks marked Done, rounded to the nearest whole percent. Projects with no tasks show 0%.

## Role permissions

| Action                             | Super Admin                                                    | Organization Admin                                                         | Project Manager, Site Engineer and Contractor |
| ---------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------- |
| Sign in, dashboard and profile     | Yes                                                            | Yes                                                                        | Yes                                           |
| List and create organizations      | Yes                                                            | —                                                                          | —                                             |
| Read and edit organization details | Any organization                                               | Own organization, excluding slug changes                                   | —                                             |
| Change organization status         | Yes                                                            | —                                                                          | —                                             |
| List and view users                | All organizations and global account                           | Own organization                                                           | —                                             |
| Create users                       | Organization Admin, Project Manager, Site Engineer, Contractor | Project Manager, Site Engineer, Contractor in own organization             | —                                             |
| Edit or change status of users     | Organization-owned accounts                                    | Own organization’s non-admin accounts. May edit own name, email and phone. | —                                             |

The user API keeps organization membership fixed and excludes password changes. Status changes replace hard deletion. An active Organization Admin can be deactivated or demoted only when another active Organization Admin exists. A replica-set transaction writes the organization record before checking the remaining administrators, so concurrent API requests for that organization contend on the same document. Direct database updates bypass this guard.

### Project permissions

| Role               | Project scope and actions                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Super Admin        | Global read-only access to projects, budgets, planning, teams, tasks and comments. Can filter by organization.                                                                             |
| Organization Admin | Manages all projects within the organization, including budgets, team assignments, planning, tasks and comments. Can submit milestones.                                                    |
| Project Manager    | Manages operational details, planning, tasks and comments in assigned projects. Can submit milestones and read budgets.                                                                    |
| Site Engineer      | Reads assigned projects, planning and accessible tasks. Can submit milestones, create To Do tasks, assign new tasks to their own account, move their own tasks and comment.                |
| Contractor         | Reads basic details of assigned projects and only their directly assigned tasks. Can move and comment on those tasks. Budget, team information and unrelated task references are excluded. |

Project membership is checked alongside organization scope. Team assignment requires an eligible active account in the organization. Reassign active tasks before removing a team member. Projects are cancelled through their status. Phases that contain milestones, tasks or contractor assignments are protected from deletion. Milestone submission moves the record to Pending approval and creates a record for review.

### Task dependencies and concurrent changes

Prerequisites must belong to the same project. Graph traversal detects cycles. A task can enter Done once all prerequisites are Done. Completed dependents prevent reopening their prerequisites, and references prevent deleting prerequisite tasks. Task updates and status changes require the current `version`. The write matches the task ID, project, tenant and version, then increments the version. A stale request receives HTTP 409.

Each related write starts by updating an internal revision on the project within a MongoDB transaction. Concurrent writers to the same project contend on that document and retry against a fresh snapshot before validating dependencies, assignments or phase references. This serializes writes within a project and allows different projects to proceed independently. Database writes outside the application must preserve these invariants. The board optimistically moves the card, rolls back a rejected change, and refreshes affected queries. Comments are separate records with bounded pagination and leave the task version unchanged.

## Authentication and tenant isolation

Login verifies the bcrypt password and checks the current account and organization status. The API stores a short-lived signed JWT in an HttpOnly, SameSite=Lax cookie with the Secure flag in production. It compares the Origin header on state-changing API requests to the configured origin. Protected requests validate the JWT and reload the user and organization, so current database state controls access. The frontend restores the session through `/api/auth/me` and clears the query cache after logout or a protected API 401. Signing in or out signals other tabs on the same origin to clear their cache and check the shared cookie through `/api/auth/me`. Logout clears the browser cookie. A copied token remains valid until expiry while the account and organization remain active.

The API derives tenant context from the authenticated user. User reads and writes include that organization ID in the query. Organization Admin requests for other organizations fail before an organization lookup. Cross-tenant user lookups return 404, and explicitly gated Super Admin endpoints provide global access. Zod schemas and role checks restrict which fields and roles can be assigned.

## Decisions

- A shared database keeps local operations and schema changes simple. Organization IDs scope requests and support tenant-specific indexes.
- An HttpOnly JWT cookie supports reloads and keeps the token out of browser storage. The same-origin layout allows an exact Origin check for writes.
- Explicit role middleware and scoped queries make administrative permissions easy to trace.
- A single-node MongoDB replica set supports the multi-document transactions required by later workflows.
- A conventional MERN layout keeps the API and browser workspaces easy to run and extend.
- Refresh tokens, OAuth, email verification and password resets are deferred to keep Part 1 focused on administratively created accounts.

## Contractor work, inventory and approvals

| Role               | Operational access                                                                                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Super Admin        | Global reads with organization filtering.                                                                                                                                                    |
| Organization Admin | Manages contractor profiles and assignments, stock, reservations, and approval decisions across the organization.                                                                            |
| Project Manager    | Manages work assignments, requests, consumption and approval decisions in assigned projects. Can view organization material availability and assigned-project movements.                     |
| Site Engineer      | Reads material availability and project work in scope, submits material and milestone requests, and cancels their own pending material requests. Contractor financial fields are restricted. |
| Contractor         | Reads their own profile, work history and invoices. Progress and invoice submissions require an active profile, an active account, and current project membership.                           |

The API groups these workflows under `/api/contractors`, `/api/contractor-assignments`, `/api/invoices`, `/api/materials`, `/api/material-requests` and `/api/approvals`. Materials have controlled adjustment and movement-history endpoints. Material requests support `cancel`, `consume` and `release`. The common approval endpoints are `POST /api/approvals/:id/approve` and `POST /api/approvals/:id/reject`, with a `comment` field required for rejection.

Contractor profiles link existing Contractor accounts. Assignments use the existing project team. Organization Admins can add a contractor to the team while creating work. Active work and pending or approved unpaid invoices block team removal. Owners retain access to historical work and invoices. Progress history is append-only, and progress percentages cannot regress. Invoice commitments include pending and approved invoices. An assignment write serializes submissions before totaling commitments. A rejected invoice frees its commitment. A corrected invoice uses a new invoice number so the original remains in history.

Inventory is shared across each organization. Physical stock is the amount on hand. Reserved stock is the amount held against outstanding requests. Available stock is physical minus reserved. Quantities are whole units in each material's configured base unit, and prices and invoice amounts are integer paise. Consumption records capture the unit cost at issuance.

Stock is reserved at submission so two requests cannot promise the same units while awaiting review. MongoDB checks available stock through a conditional write. The reservation, request, approval and ledger entry commit in one transaction. Approval retains the reservation. Rejection and pending cancellation release it. Consumption reduces both physical and reserved quantities. Releasing unused stock preserves past consumption and closes the request. Opening stock and adjustments are recorded in the same transaction as their ledger entries.

Request keys are unique per organization and requester. Equivalent retries return the existing request. Reusing a key with changed input returns HTTP 409. The browser retains the key while retrying an unchanged form. Adjustments and consumption also accept operation keys. Reviewers cannot decide their own submissions. Decisions and their resource updates commit together and are recorded with reviewer comments, timestamps and history. Rejected milestones can be resubmitted as new approval cycles. Startup and seeding reconcile legacy pending milestones while preserving their status.

Run `npm test` for all integration tests or `npm run test -w server -- tests/part3.test.ts` for contractor, inventory and approval coverage.

## Real-time collaboration

Socket.IO runs on the Express HTTP listener. The same-origin Vite proxy forwards both polling and WebSocket traffic at `/api/socket.io` under the existing session cookie path. The server validates the configured browser origin and reuses the HttpOnly JWT session, checking expiry, account status and organization status. User rooms are assigned by the server. Before delivering updates, the server rechecks current tenant, project and parent-resource access. Task invalidations carry an authorized task ID and version. Other messages generally request a scoped refresh with no business payload. Former assignees and users removed from a team receive an access refresh.

REST owns every write. Live events are best-effort and emitted after a write succeeds or its transaction commits. MongoDB remains authoritative. The client refreshes active collaboration queries and unread counts after authenticating on reconnect. It defers task refetches during an optimistic move, then refreshes after settlement. A stale task version still returns HTTP 409. The rejected move rolls back where its optimistic values are still present, and an edit conflict keeps the draft available. The app targets one server instance and requires no external services or paid subscriptions.

To demonstrate synchronization, sign in as `manager.northfield@example.com` and `engineer.northfield@example.com` in separate browser profiles. Open Northfield Residential Complex and its Tasks tab. Change an eligible task's status, then add a comment. Observe the other profile and the connection indicator. Disable that profile's network, make a change in the connected profile, then restore the network to see the missed change. Open the same task in two manager sessions and save both drafts in order to exercise version conflicts.

## Documents and attachments

| Role               | Read                                                                        | Upload and deletion                                     |
| ------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------- |
| Super Admin        | Global project documents and attachments                                    | Read only                                               |
| Organization Admin | Organization projects and their attachments                                 | Manage eligible files in the organization               |
| Project Manager    | Assigned projects and their attachments                                     | Manage eligible files in assigned projects              |
| Site Engineer      | Assigned project documents and task attachments                             | Upload those categories and delete own eligible uploads |
| Contractor         | Attachments on directly assigned tasks and own invoices in current projects | Upload and delete own eligible attachments              |

Approved or paid invoice attachments are locked for every role. Pending and rejected invoices can accept attachments. Contractor project membership alone grants access to no general documents. Task deletion removes attachment metadata in the task transaction and cleans up the corresponding files after commit. Downloads verify current parent access before sending the file as an attachment.

`POST /api/documents` receives one PDF, JPEG, PNG or WebP file via Multer. The extension, declared MIME type and file signature must agree. There are basic structural checks for truncated files. Site photographs must be images. The default and maximum per-file limit is 10 MiB. Set `MAX_UPLOAD_SIZE` in bytes to lower it. `UPLOAD_DIR` defaults to the ignored `.uploads` directory relative to the API process working directory. Keep it private and mount a persistent volume there when deploying in a container. Files use UUID names and are served only by the authenticated download route. Antivirus scanning is outside this assignment.

Multipart files are buffered under the configured limit, validated and written privately before metadata commits. Failed metadata writes trigger file cleanup. Deletes remove authorized metadata first, then attempt filesystem cleanup. A failed cleanup or a process crash can leave a private file that needs manual cleanup. Keep the database and upload directory together when backing up.

## Notifications and activity

Notifications are persistent and scoped to the signed-in user. New assignees, reviewers, requesters and eligible project team members receive notifications for assignments, approval submissions and decisions, team additions and project status changes. Links are resolved against current access. The server checks deadlines at startup and every 15 minutes. Incomplete tasks can generate one due-soon reminder within 24 hours and one overdue reminder per assignee and due timestamp. A unique database index deduplicates concurrent checks, and a changed deadline creates a new reminder window.

Activity logs are append-only through the app. They store actor snapshots, actions, resource identifiers and timestamps. Transactional tasks, approvals, stock, invoices and document metadata write audit records in the same database transaction. Ordinary administrative CRUD writes its audit record after saving and logs a persistence failure separately. Contractors have no general activity feed. Site Engineers can view planning, task and material-request activity in their assigned projects. Audit summaries omit amounts, reviewer comments, filenames and credentials.

Run `npm test` for the full isolated replica-set integration suite or `npm run test -w server -- tests/part4.test.ts` for sockets, uploads, notifications and audit coverage. `npm run seed` adds repeatable collaboration fixtures to the existing fictional data.

## Project costs and contractor payments

SiteTrack uses simplified project-cost reporting. All persisted money is integer INR paise. Rupee entry converts decimal strings directly to paise, and the UI formats money with `Intl.NumberFormat`. Material costs multiply consumed quantity by the unit-cost snapshot on the inventory movement. Each positive-cost movement creates one expense in the consumption transaction. Zero-cost consumption keeps its inventory movement. Reservations, releases and warehouse adjustments stay in the inventory ledger.

Actual project expenses sum material consumption, recorded contractor payments, and active manual expenses. Approved unpaid invoice balances appear separately as outstanding commitments. Contractor agreed amounts are work limits. Remaining budget equals estimated budget minus actual expenses. Projected committed cost adds outstanding invoices to actual expenses. Utilization is actual expenses divided by estimated budget, rounded to one decimal place. A zero-budget project displays unavailable utilization and shows an overrun whenever it has actual expenses. Overruns are highlighted, and authorized users can still record expenses.

Contractor payments are manually recorded, fictional transactions. The invoice stays approved throughout partial and full payment. An atomic invoice predicate checks the amount against the remaining balance. The payment, expense, controlled `paidAmountPaise` update, audit entries and contractor notification commit together. `paidAt` is set on full payment. Unique keys scoped to the recorder prevent duplicate submissions, and unique expense source references tie automatic costs to a payment or movement. Manual corrections void the original record with a reason. Automatic expenses and recorded payments retain their history.

| Role               | Financial access                                                              |
| ------------------ | ----------------------------------------------------------------------------- |
| Super Admin        | Global read access with organization and project filtering                    |
| Organization Admin | Organization financial records, project budgets, expenses and payments        |
| Project Manager    | Assigned-project summaries, expenses and payments                             |
| Site Engineer      | Operational dashboard and permitted task, milestone and material-request data |
| Contractor         | Own assignments, invoices, outstanding balances and payment history           |

Financial routes include `GET /api/expenses`, `POST /api/expenses`, `POST /api/expenses/:id/void`, `GET /api/payments`, `GET/POST /api/invoices/:id/payments`, `GET /api/financial-summary` and `GET /api/projects/:id/financial-summary`. The summary reads expenses and invoice balances in one database snapshot, keeping committed costs consistent during concurrent payments. Finance events contain only an invalidation type. Authorized tabs and dashboards fetch current records after commit or reconnect.

`GET /api/dashboard` accepts a project filter and a Super Admin organization filter. Active sites are in-progress projects. Pending tasks are incomplete visible tasks, and pending material requests are awaiting approval. Delayed milestones are incomplete milestones due before today in UTC. Overall progress is task-weighted, calculated as the share of completed visible tasks. Project progress uses the same formula within each project. Contractor counts use distinct profiles within scope. A contractor's reported work progress is the average of their own assignment progress. Budget charts use the same totals as the Expenses workspace.

Run `npm run reconcile:expenses -w server` against the configured database to backfill positive-cost historical consumption. The command takes cost and expense date from the movement, reports inconsistent movement IDs, and preserves inventory quantities. It is safe to repeat.

`npm run seed` adds fictional manual and material costs, approved invoice commitments, partial payments and a fully paid invoice. Northfield Residential Complex stays within budget, Birch Park Townhomes approaches its limit, and Harbor View Clinic exceeds its budget. Run `npm run test -w server -- tests/part5.test.ts` for finance, concurrency, dashboard authorization and live event coverage. Run `npm test` for the full integration suite.
