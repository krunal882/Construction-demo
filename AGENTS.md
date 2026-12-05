# SiteTrack conventions

## Stack and implementation

Use Node.js 24 LTS, npm workspaces and strict TypeScript. The client uses React, Vite, Material UI with Emotion, React Router, Axios, TanStack Query and Lucide. Use Tailwind selectively for layout. Keep a small MUI theme, use MUI's built-in components and add reusable components only for application behavior or real duplication. Keep the dark slate sidebar, light content, blue actions and compact, accessible layouts.

Use TanStack Query for server state and relevant invalidation, React Context for authentication and genuinely shared state, and local state for simple UI. Keep query keys consistent, clear cached data on session changes and prefer existing API helpers. Use DataGrid Community for suitable server-driven tables and React Hook Form with Zod for larger forms. Keep backend validation authoritative.

The server uses Express, Mongoose and MongoDB, Zod, bcrypt, jsonwebtoken, Helmet and express-rate-limit. Use routes, middleware, models and small CRUD controllers. Introduce services for multi-step business rules or transactions. Prefer established libraries when they remove meaningful code and native APIs for simple operations. Avoid duplicate libraries, repositories, generic CRUD, abstract controllers, dependency injection, CQRS, microservices and custom event buses.

Every organization-owned resource needs an organizationId. Derive scope from the authenticated database user and put it directly in reads and writes. Apply project-level permissions where relevant, allowlist fields and roles, and authorize Super Admin global access explicitly. Keep authentication, role checks and tenant filtering distinct. Verify access with Vitest and Supertest against an isolated database. Local MongoDB uses Docker Compose and a replica set.

## Future parts

- **Projects and tasks:** Keep projects, phases, milestones and tasks related. Use tabs for project details and dnd-kit for Kanban. Validate dependencies on the server, prevent cycles including concurrent edits, and apply tenant and project permissions. Use server-driven search, sorting, filtering and pagination where needed.
- **Contractors, inventory and approvals:** Use straightforward assignments and restrict contractors to assigned resources. Use conditional writes and transactions to prevent negative stock or duplicate allocation. Record inventory movements and define reservation, consumption and release rules. Make repeated approvals safe. Share an approval model for materials, invoices and milestones where it fits, with explicit resource rules, reviewer comments, history and timestamps.
- **Collaboration:** Use REST for writes and Socket.IO to broadcast committed changes. Authenticate connections, authorize rooms and scope each event by organization, project and resource. Handle access changes, disconnections and re-fetch on reconnect. Use TanStack Query for optimistic updates and synchronization, atomic version checks with HTTP 409 for conflicts, and rollback plus refresh on failure. Keep business rules in one place.
- **Documents:** Use Multer or an established multipart library. Validate size, allowed types and actual content where appropriate. Generate safe filenames and use local storage outside public directories with authorized organization- and project-scoped downloads.
- **Budget and dashboard:** Use Recharts for compact, meaningful charts backed by real records. Apply tenant and project scope to aggregates. Use consistent currency units and safe arithmetic. Prevent double-counted materials and contractor payments.
- **Seed data:** Keep seeds fictional, reproducible and repeatable. Use Faker.js when it helps with names and contacts, and realistic construction-specific fixtures for projects, tasks, phases and materials. Keep credentials out of Git.
- **Dependencies and scope:** Add packages only when the corresponding feature needs them. Use Day.js when native date utilities are insufficient. Defer Redis, external locks, Kubernetes, custom role builders, workflow engines, advanced offline sync, paid integrations, custom UI systems, dark mode and internationalization unless requested.

## Workflow

Inspect relevant files and use this repository and AGENTS.md as the reference. Reuse existing components, types, middleware and utilities. Keep changes targeted to the requested part and fix root causes. Avoid unrelated rewrites, unnecessary upgrades and new abstractions. Use descriptive names, async/await, PascalCase React components and lowercase dotted backend filenames. Comment on non-obvious business, security and concurrency rules.

Run targeted checks while working and lint, type checks, builds and relevant tests at part completion. Report actual results and any verification gaps. Keep documentation in README.md, AGENTS.md and the environment examples. Do not automatically commit, push or create remotes.
