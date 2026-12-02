# Meeting Guard (MVP scaffold)

Verified, policy-controlled access to confidential Teams meetings.

A host creates a Teams meeting from the app. Every invitee gets **their own single-use link by email**. Opening it runs an **in-house access policy**, then an **emailed 6-digit code**. Only if every check passes is the person redirected to Teams; everyone else is blocked and never receives the Teams URL. Every step is written to a **hash-chained audit log** you can export and verify.

Stack: Next.js 16 (App Router) · Tailwind CSS 4 · shadcn/ui-style components · Auth.js (Microsoft Entra ID) · Postgres + Drizzle · SendGrid · Docker.

## What works today

| Area | Status |
|---|---|
| Host sign-in (Entra ID, or dev login in mock mode) | Built |
| Create meeting (Teams via Graph, or Mock provider), per-invitee links, invitation emails (SendGrid or console) | Built; Graph create has timeout/retry, time validation and orphan cleanup when the DB write fails. Not yet run against a live tenant |
| Reschedule/retitle a meeting (Graph `PATCH`), recalculate link expiry, optional re-invite | Built |
| Delete/cancel (Graph `DELETE`), local cancellation, revoke every link, audit the provider cleanup result | Built |
| Secure bulk invitations: revoke current links and email every non-blocked invitee a new personal single-use link | Built (bounded concurrency, per-invitee outbox + audit rows) |
| Gateway: open link, email code, 3 policy checkpoints, atomic single-use redirect, Teams-URL allowlist | Built and tested |
| Policy engine: identity lists, time window, network (CIDR, country), device binding, attempts | Built and tested; presets only (no rule editor UI yet) |
| Audit: trace id per attempt, hash chain, viewer, CSV/JSON export, verify | Built and tested |
| Host dashboard: status board, live activity feed, edit, resend, resend all, revoke, cancel, Join as host | Built |

Proof scenarios from the plan covered by automated tests: P1, P2, P4, P5/P6, P7, P8, P10, P11, P12, P14, P15 (see `tests/gateway.integration.test.ts`).

## Quick start (no Microsoft tenant needed)

```bash
cp .env.example .env            # then set AUTH_SECRET and OTP_SECRET (openssl rand -base64 32)
# in .env for local work: AUTH_DEV_LOGIN=true  MEETING_PROVIDER=mock  MAILER=console  AUTO_MIGRATE=true
docker compose -f docker-compose.dev.yml up -d     # Postgres on :5432
npm install
npm run dev                                         # http://localhost:3000
```

Sign in with the dev login, create a meeting, and watch the terminal: the console mailer prints each invitation link and each code. Opening a link, requesting a code, and verifying lands on a stand-in "mock Teams lobby" page.

`npm run seed` creates a demo meeting from the command line.

## Tests

```bash
npm test                                 # unit tests always run
DATABASE_URL=postgres://postgres:postgres@localhost:5432/meetingguard npm test   # also runs the Postgres integration tests
npm run typecheck && npm run lint
```

The integration suite truncates every table in the database it points at. Use a throwaway database.

## Connect the real services

**Microsoft Entra ID (host sign-in and Teams meetings)**
1. Entra admin center, App registrations, New registration (single tenant).
2. Redirect URI (Web): `https://<your-domain>/api/auth/callback/microsoft-entra-id`.
3. Certificates and secrets: create a client secret.
4. API permissions, Microsoft Graph, delegated: `User.Read`, `OnlineMeetings.ReadWrite`, `offline_access`, `openid`, `profile`, `email`. Grant admin consent if your tenant requires it.
5. Set `AUTH_MICROSOFT_ENTRA_ID_ID`, `_SECRET`, `_ISSUER` (`https://login.microsoftonline.com/<tenant-id>/v2.0`) and `MEETING_PROVIDER=teams`.
6. The host account needs a Teams licence. Meetings made this way are not calendar events, so use the **Join as host** button.

**SendGrid**: verify a sender or domain, create an API key with Mail Send, set `MAILER=sendgrid`, `SENDGRID_API_KEY`, `SENDGRID_FROM` (must be a verified sender). Click tracking, open tracking and Google Analytics tracking are disabled in code so personal single-use links are never rewritten or pre-fetched. Transient SendGrid failures (429/5xx) are retried a few times.

## Host API

All routes require a signed-in host session. Browser requests must be same-origin; the responses never contain the Teams join URL.

| Method | Route | Purpose |
|---|---|---|
| `PATCH` | `/api/meetings/:id` | Update `title`, `startsAt` and/or `endsAt`. The Teams meeting is updated first, then the local row, then every active link's expiry is moved to the new closing window. Send `"reinvite": true` to email every non-blocked invitee a fresh personal link afterwards. |
| `DELETE` | `/api/meetings/:id` | Delete the Teams meeting (Graph `DELETE`), mark the meeting cancelled locally and revoke every link. Provider failures are recorded in the audit chain; local cancellation still proceeds. |
| `POST` | `/api/meetings/:id/invitations` | Secure bulk invitation: revoke the current links and email every non-blocked invitee a new personal single-use link. Rate limited per host. |

Rescheduling requires both Graph times to change together, so the provider always sends `startDateTime` and `endDateTime` in one `PATCH`. A DB failure after Teams was updated triggers a best-effort rollback to the old time.

## Deploy on a VPS with Docker

1. Point a DNS A record for your domain at the VPS; open ports 80 and 443.
2. `cp .env.example .env` and set `APP_URL=https://<domain>`, `DOMAIN`, `POSTGRES_PASSWORD`, `AUTH_SECRET`, `OTP_SECRET`, the Entra and SendGrid values, `MEETING_PROVIDER=teams`, `MAILER=sendgrid`, `AUTH_DEV_LOGIN=false`.
3. `docker compose up -d --build` (Caddy gets the HTTPS certificate automatically; migrations run at start).
4. Check `https://<domain>/api/health` and `docker compose logs -f app`.
5. Back up with `docker compose exec db pg_dump -U postgres meetingguard > backup.sql`.

The app container is not published to the internet, only Caddy is. That is what makes `TRUST_PROXY=true` (using `X-Forwarded-For` for audit IPs) safe. If you change the topology, review it.

## Layout

```
app/(host)/           dashboard, new meeting, meeting detail (edit/reschedule), audit viewer (host login required)
app/j/[token]/        public gateway page
app/api/j/[token]/    start (send code) and verify (decide and redirect)
app/api/meetings/     host API: update (PATCH), delete (DELETE), bulk invitations (POST)
lib/policy/           schema, presets, pure evaluate()
lib/gateway/          openLink / startOtp / verifyOtp (3 checkpoints, atomic use)
lib/audit/            hash chain and append/verify
lib/host/             create, update, resend (single/bulk), revoke, cancel
lib/providers/        meeting (teams, mock) and mail (sendgrid, console)
drizzle/              SQL migrations
```

## Security notes

- Link tokens: 256-bit random, only the SHA-256 hash is stored. Codes are stored as HMACs bound to the link.
- The Teams URL is never in page HTML or an API response before an allow decision; it is released only as an HTTP 303 redirect.
- The stored join URL is allowlisted to Microsoft Teams hosts (or the app's own origin for the mock provider) before the redirect, so a tampered row cannot turn the gateway into an open redirect.
- Opening a link never consumes it and never sends email (email scanners fetch links). The code is sent only when the person clicks.
- Device binding happens when the code is requested, not when the page opens, for the same reason.
- Denials look identical to invitees except for expired, not-yet-open and already-used states.
- Microsoft tokens live only in the encrypted session cookie and are not exposed through `/api/auth/session`.
- Logs never contain tokens, codes or join URLs, except the development console mailer by design.

## Known limits and deviations from the plan

- **After the redirect, a verified person could forward the raw Teams URL.** The meeting is created with lobby bypass for the organiser only, so strangers wait in the lobby, but this must be confirmed against a real tenant (test P13).
- The app knows who was redirected, not who entered Teams. It says "Redirected to Teams", never "Joined".
- The Teams provider has not been run against a live Microsoft tenant. Verify meeting creation, update (`PATCH`), delete (`DELETE`), the `externalId` sent on create, and the lobby settings first.
- Bulk invitations are sent as individual SendGrid messages (one personal link each) with at most 4 in flight; there is no SendGrid batch/`personalizations` request, because each body is a different personal link.
- Creating a meeting through the browser form (a Next.js server action) was not exercised end to end in a browser; the service code behind it is covered by tests.
- Rate limiting is in memory: fine for one container, move to Postgres or Redis before running several.
- shadcn/ui components were written by hand in the "new-york" style (the shadcn CLI could not reach its registry during the build). `components.json` is included so `npx shadcn add ...` works for more.
- Cache Components is turned off: every page here is dynamic.
- One invitee's happy path writes 7 audit events (the plan said "at least 8").
- Not built yet: policy rule editor UI, audit retention purge job, per-attempt email notifications to the host.

## Next steps

1. Run the Teams provider against your tenant, then test P13 (raw URL from an uninvited account) and record the lobby behaviour.
2. Add the policy rule editor and the host alert on repeated failures.
3. Move rate limits to Postgres, add the retention purge job, and anchor audit head hashes outside the database.
