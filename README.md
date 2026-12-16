# Nexus

Nexus is a workspace for club communication and collaboration. This development branch includes a Next.js client, Supabase migrations and automated tests. It has no deployment workflow.

## Local checks

Use Node 24 and run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. The isolated database tests run in PGlite.

The browser suite requires Chrome, Docker and an isolated local Nexus Supabase stack with the project migrations applied, Auth, Mailpit and Realtime enabled. The local scripts check the API endpoint and provisioning helpers check project linkage. Run `npm run local`, then `npm run e2e` in a second terminal. Test only with synthetic accounts. Never point the suite at a hosted database.

The resource library currently opens shared references in Google. Google controls file access. Live OAuth, production email delivery and public hosting are pending.
