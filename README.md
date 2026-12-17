# Nexus

Nexus is a workspace for club communication and collaboration. This development branch includes a Next.js client, Supabase migrations and automated tests. It has no deployment workflow.

## Local checks

Use Node 24 and run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. The isolated database tests run in PGlite.

The browser suite requires Chrome, Docker and an isolated local Nexus Supabase stack with the project migrations applied, Auth, Mailpit and Realtime enabled. The local scripts check the API endpoint and provisioning helpers check project linkage. Run `npm run local`, then `npm run e2e` in a second terminal. Test only with synthetic accounts. Never point the suite at a hosted database.

The resource library currently opens shared references in Google. Google controls file access. Live OAuth, production email delivery and public hosting are pending.

## Try three accounts in one browser

With the existing local Nexus stack running and all checked-in migrations applied locally, run `npm run preview:lab`. On a Mac, `scripts/Open-Nexus.command` opens a running preview or builds and starts one. Visit http://127.0.0.1:3100/ and open Owner, Coach and Guest in separate tabs. Each tab has a separate origin on ports 3101–3103. General is shared. Only Owner can post announcements. Coach can also post in practice. Staff is initially private to Owner and Coach.

Try shared tasks and calendar events in general. Compare private entries, RSVP and attendance across tabs. Polls, Forms and Notifications are under More on narrow screens. For anonymous polls, totals appear after closure. Small groups may still infer individual choices. The preview does not send external email or connect to Google.

This is a local-only test harness. Anyone with access to the computer can sign into these synthetic accounts. Keep it on loopback, use fictional data and never expose these ports through a tunnel. The account launcher is separate from the normal application. Restarting renews the three lab passwords and preserves messages and permission changes. Reopen the account links after a restart. The running preview keeps its own build snapshot while development continues. Stop it with Ctrl+C in its terminal.

## Optional Google Drive connection

Disabled by default. The server requires the five NEXUS_DRIVE variables listed in .env.example. Use a dedicated 32-byte base64 encryption key and a server credential for the same database as the app. Keep these values in server-only configuration. Use an approved web OAuth client with the exact origin plus /drive-return registered. The local development origin is http://127.0.0.1:3000. Redact query strings in request logs before using a real OAuth client. The static test club serves links only.

The integration requests https://www.googleapis.com/auth/drive.file for individually authorized files. No central access or sharing changes are enabled. Local tests simulate Google. Live consent and revocation still require verification.

## Calendar export

Calendar export offers a one-time ICS file for personal events or one accessible non-DM channel. It includes event titles and start times, up to 1,000 events. Keep files private.

The subscription adapter is off by default. Keep it off until external calendar sharing is approved and the hosting stack removes query strings from all logs, traces and analytics. Subscription URLs are bearer credentials. Never log or share them. A server with approved access requires a fixed HTTPS NEXUS_CALENDAR_ORIGIN and server-only NEXUS_CALENDAR_DB_KEY for the same Supabase instance. Do not expose that key to client code. Subscriptions cover 30 days back through one year ahead, at most 1,000 events. Each link expires after 90 days. Replacing or revoking a link stops future reads but cannot erase existing copies. The static test club supports downloads only.
