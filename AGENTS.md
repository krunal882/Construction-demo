# SiteTrack conventions

SiteTrack uses npm workspaces with a React, Vite, TypeScript and Tailwind client and an Express, TypeScript, MongoDB and Mongoose API. Use Node.js 24 LTS, strict TypeScript, React Router, Axios, TanStack Query, React Context and Lucide. Use Zod at API boundaries, Vitest and Supertest for integration tests, and Docker Compose for local MongoDB.

Keep conventional routes, controllers, models and middleware. Use async/await, descriptive names, PascalCase React components and lowercase dotted backend filenames. Prefer small, explicit controllers and shared utilities where duplication warrants them. Introduce services when business logic warrants them. Avoid repository layers, generic CRUD factories, dependency injection containers and unnecessary packages. Use original UI and fictional fixtures. Keep responses consistent and credentials out of Git.

Every organization-owned document needs an organizationId. Derive tenant scope from the authenticated database user and put it in read and write filters. Validate and allowlist inputs and roles. Grant global access explicitly in role-gated endpoints. Preserve the separation between authentication, role authorization and tenant filtering. Test tenant isolation using an isolated database.

Implement one requested part at a time. Part 1 covers the foundation and administration. Parts 2–6 cover project delivery, contractor and inventory workflows, collaboration, budget and dashboard, and submission preparation. Update relevant documentation and run lint, type checks, builds and tests before finishing.
