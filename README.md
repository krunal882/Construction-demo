# SiteTrack

SiteTrack is a multi-tenant construction management platform. Part 1 provides sign-in, role-based access, organization and account administration, and an authenticated landing page.

## Stack and structure

- `client/` contains the React, Vite and TypeScript interface. Material UI and Emotion provide UI controls, MUI DataGrid Community handles server-driven admin lists, and Tailwind handles selected layouts. React Hook Form and Zod validate administration forms. React Router handles navigation, Axios calls the API, React Context holds the signed-in user, TanStack Query manages fetched data, and Lucide supplies icons.
- `server/` contains the Express API, Mongoose models, Zod validation, bcrypt password handling, JWT sessions and integration tests. The HTTP listener lives in `server/src/server.ts`. Tests import the application factory from `server/src/app.ts`.
- The root contains npm workspace scripts, ESLint and Prettier configuration, and Docker Compose for local MongoDB.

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

### Install and start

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
| Server | `SEED_PASSWORD`          | Development-only password for newly seeded accounts.                         |
| Client | `VITE_API_BASE_URL`      | Browser API path, defaults to `/api`.                                        |
| Client | `API_PROXY_TARGET`       | Vite development proxy target, defaults to `http://localhost:4000`.          |

Use the same origin for the frontend and API. Vite proxies `/api` in development. For production, serve `client/dist` over HTTPS with SPA fallback for frontend routes and reverse-proxy `/api` to the Express server. Set `FRONTEND_ORIGIN` to that public HTTPS origin and provide production environment values before `npm start`.

## Commands

| Command             | Purpose                                                                                            |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| `npm run dev`       | Start the API and Vite development server.                                                         |
| `npm run seed`      | Insert missing fictional accounts and organizations. Existing records and passwords are preserved. |
| `npm run lint`      | Run ESLint.                                                                                        |
| `npm run typecheck` | Check TypeScript in both workspaces.                                                               |
| `npm test`          | Run API integration tests against an isolated ephemeral MongoDB replica set.                       |
| `npm run build`     | Build client and server for production.                                                            |
| `npm start`         | Run the compiled Express API.                                                                      |
| `npm run format`    | Format the repository with Prettier.                                                               |

The tests start their own MongoDB process and never use `MONGODB_URI`. The first run downloads the MongoDB binary unless a compatible local binary is supplied through `MONGOMS_SYSTEM_BINARY`. On Windows, for example, set that variable to the full path of an installed `mongod.exe` before running `npm test`.

## Demo accounts

All accounts initially use the `SEED_PASSWORD` value from `server/.env`. The seed creates three organizations and 22 users in a fresh database.

| Role               | Northfield Construction                                                   | Summit Buildworks                                                 | Cedarstone Infrastructure                                                 |
| ------------------ | ------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Organization Admin | `admin.northfield@example.com`                                            | `admin.summit@example.com`                                        | `admin.cedarstone@example.com`                                            |
| Project Manager    | `manager.northfield@example.com`, `manager2.northfield@example.com`       | `manager.summit@example.com`, `manager2.summit@example.com`       | `manager.cedarstone@example.com`, `manager2.cedarstone@example.com`       |
| Site Engineer      | `engineer.northfield@example.com`, `engineer2.northfield@example.com`     | `engineer.summit@example.com`, `engineer2.summit@example.com`     | `engineer.cedarstone@example.com`, `engineer2.cedarstone@example.com`     |
| Contractor         | `contractor.northfield@example.com`, `contractor2.northfield@example.com` | `contractor.summit@example.com`, `contractor2.summit@example.com` | `contractor.cedarstone@example.com`, `contractor2.cedarstone@example.com` |

Use `superadmin@example.com` for the global Super Admin.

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

## Authentication and tenant isolation

Login verifies the bcrypt password and checks the current account and organization status. The API stores a short-lived signed JWT in an HttpOnly, SameSite=Lax cookie with the Secure flag in production. It compares the Origin header on state-changing API requests to the configured origin. Protected requests validate the JWT and reload the user and organization, so current database state controls access. The frontend restores the session through `/api/auth/me` and clears the query cache after logout or a protected API 401. Logout clears the browser cookie. A copied token remains valid until expiry while the account and organization remain active.

The API derives tenant context from the authenticated user. User reads and writes include that organization ID in the query. Organization Admin requests for other organizations fail before an organization lookup. Cross-tenant user lookups return 404, and explicitly gated Super Admin endpoints provide global access. Zod schemas and role checks restrict which fields and roles can be assigned.

## Decisions

- A shared database keeps local operations and schema changes simple. Organization IDs scope requests and support tenant-specific indexes.
- An HttpOnly JWT cookie supports reloads and keeps the token out of browser storage. The same-origin layout allows an exact Origin check for writes.
- Explicit role middleware and scoped queries make administrative permissions easy to trace.
- A single-node MongoDB replica set supports the multi-document transactions required by later workflows.
- A conventional MERN layout keeps the API and browser workspaces easy to run and extend.
- Refresh tokens, OAuth, email verification and password resets are deferred to keep Part 1 focused on administratively created accounts.

Project delivery, inventory, approvals, collaboration, financial workflows and dashboard metrics are scheduled for later parts.
