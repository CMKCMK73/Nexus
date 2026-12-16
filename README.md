# Nexus

Nexus is a workspace for club communication and collaboration. This development branch includes a Next.js client, Supabase migrations and automated tests. It has no deployment workflow.

## Local checks

Use Node 24 and run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. The isolated database tests run in PGlite.

The browser suite requires Chrome, Docker and an isolated local Nexus Supabase stack with the project migrations applied, Auth, Mailpit and Realtime enabled. The local scripts check the API endpoint and provisioning helpers check project linkage. Run `npm run local`, then `npm run e2e` in a second terminal. Test only with synthetic accounts. Never point the suite at a hosted database.

The resource library currently opens shared references in Google. Google controls file access. Live OAuth, production email delivery and public hosting are pending.

## Try three accounts in one browser

With the existing local Nexus stack running and migrations through 021 installed, run `npm run preview:lab`. On a Mac, `scripts/Open-Nexus.command` opens a running preview or builds and starts one. Visit http://127.0.0.1:3100/ and open Owner, Coach and Guest in separate tabs. Each tab has a separate origin on ports 3101–3103. General is shared. Only Owner can post announcements. Coach can also post in practice. Staff is initially private to Owner and Coach.

This is a local-only test harness. Anyone with access to the computer can sign into these synthetic accounts. Keep it on loopback, use fictional data and never expose these ports through a tunnel. The account launcher is separate from the normal application. Restarting renews the three lab passwords and preserves messages and permission changes. Reopen the account links after a restart. The running preview keeps its own build snapshot while development continues. Stop it with Ctrl+C in its terminal.
