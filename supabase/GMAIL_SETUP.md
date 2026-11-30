# Gmail: local implementation, not deployed or connected

No migration or function has been deployed. Existing applications and dashboard styles are retained. The collapsed Gmail section below the table is the only dashboard addition.

## Next setup step

Create `supabase/functions/.env.local` from `supabase/functions/.env.example` and edit it privately. Never paste secrets into chat. This file must remain Git-ignored. Google client secrets and the token encryption key must never use a `VITE_` prefix. Generate the 32-byte encryption key locally with `openssl rand -base64 32`; keep it in your password manager as well. Losing/changing it makes existing connections unreadable; disconnect/reconnect or perform a deliberate key migration. Do not reuse your Supabase key.

The implemented callback is `https://YOUR_PROJECT_REF.supabase.co/functions/v1/gmail-callback`. Register that exact address on your Google Web OAuth client before a future hosted deployment. `APP_ORIGIN` must exactly match the frontend origin (currently `http://127.0.0.1:5173`). Do not connect yet: the backend is not deployed.

## Local validation before deployment

Use a separate local Supabase instance with Docker and the Supabase CLI. Initialize the normal local CLI configuration if necessary; merge the function settings from `config.toml` instead of losing them. Apply both migrations ONLY to that disposable local database. Supply a local callback URL to Google if testing actual OAuth locally; Google redirects must match exactly. Serve functions with `supabase functions serve --env-file supabase/functions/.env.local`. The Supabase runtime supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`; never put the backend key in React.

`gmail` retains gateway JWT validation and also verifies identity with `auth.getUser()`. Only `gmail-callback` disables gateway JWT checking, because Google cannot send a Supabase JWT: it instead requires a random, hashed, expiring, single-use state. Do not disable validation for `gmail` to work around deployment configuration errors.

Run `npm run test:gmail`, `npm run test:gmail:handlers`, `npm run test:supabase`, `npm run test:dashboard`, and `npm run build`. Deno checks: `deno check supabase/functions/gmail/index.ts supabase/functions/gmail-callback/index.ts`. Run `supabase/tests/gmail.sql` in a disposable local database after the migrations. These database checks must not be run against your personal production data.

## Design and security

Google read-only scope only; no Gmail send, modify or delete calls. Separate from Supabase login; Gmail access and refresh tokens never enter React or browser storage. Existing Supabase login session persistence is unchanged. Refresh tokens are encrypted with AES-256-GCM, unique nonces and user-bound authenticated data; the encryption key lives outside the database in Edge Function secrets. Access tokens exist only in function memory. Database browser roles cannot access credential or OAuth-state tables. Backend privileged access is limited to verified owner IDs. Application reads use caller RLS; approval uses an owner-checked atomic database function.

OAuth state expires after ten minutes and is consumed atomically. Denial consumes state too. The callback stages encrypted credentials for five minutes and returns a fresh one-time proof in the URL fragment. Finalization requires both that proof and the initiating Supabase user, preventing cross-account linking through a forwarded authorization link. The fragment is removed immediately; it contains no Google OAuth token. Starting another connection or disconnecting removes that user's pending credentials. Lifecycle hardening and the scheduled cleanup are now prepared in migrations 202611020003 and 202611020004; neither has been applied. See GMAIL_LIFECYCLE.md for rollout and validation requirements. Exactly the read-only grant is accepted; no broader grant is silently accepted. Connecting an already connected account requires disconnect first. Expired authorization yields a safe error and requires reconnection. Tokens, raw provider errors and email bodies are never logged by application code. Deployment review must also ensure infrastructure logs redact callback query strings, authorization headers and request bodies.

Sync is manual and bounded to the latest 50 matching messages in the last 30 days. It fetches plain text, ignores attachments and does not store full bodies or send data to external AI. This first release uses conservative English phrases, exact company and position matches and unique candidate matching. It will intentionally miss HTML-only, non-English or ambiguous messages. Repeated scans of a very busy mailbox may revisit the same 50; older backlog paging is not implemented. A skipped message is not a confirmed negative classification.

Proposals do not update applications. Each needs review and explicit confirmation. Unique `(user_id,message_id)` prevents repeat proposals, including dismissed proposals. Approval locks the proposal and application, checks owner and original version, and records history in the same transaction. Concurrent manual edits cause `stale`, not overwrite. Rejection is never automatically reversed and acknowledgments do not downgrade later stages. No proposal or audit row can be written from the browser except through the review RPC. Original emails are untrusted evidence, so the user must review them before approving.

Disconnect revokes Google access then removes the encrypted token; failures are surfaced for retry. It cancels pending OAuth states. Applications, proposals and history are retained. Disconnect does not mean erase history. A separate data-erasure flow is not included. If Google revocation cannot complete, use Google's account connections page to revoke access and resolve server cleanup before reconnecting.

## Before release

Run real two-user RLS/transaction tests on a disposable database, mocked and live OAuth consent/denial/replay/expiry tests, refresh/revocation failures, concurrent sync/disconnect, and browser confirmation tests. Local pure-function tests and a frontend build do not establish a working deployed integration.

For personal Testing-mode use, Google normally expires Gmail refresh tokens after seven days. Personal-use verification exceptions may apply, but wider distribution needs review of restricted-scope verification and server-side data processing/security-assessment requirements. https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification

Deployment, production migration and connecting the mailbox are separate future actions requiring user authorization.

Validation update (2026-11-02): Deno 2.9.6 was installed with permission in `/private/tmp/jobdone-deno-check`. Native `deno check` passed for both Edge Functions. Docker, Supabase CLI and PostgreSQL are not installed; the disposable database SQL tests remain unrun. No hosted migration, deployment, live Supabase test or Gmail connection was performed.

Completed checks: frontend TypeScript and production build; existing local Supabase/import and dashboard tests; Gmail detection, encryption, tamper/owner binding and migration-structure tests. Edge Function source passed strict TypeScript against the installed Supabase types with a minimal Deno ambient declaration in a temporary verification copy; this is not a Deno runtime check. No live Gmail tests or production SQL were executed.

The new `npm run test:gmail:handlers` runs actual handler source against in-memory database and Google doubles, with no environment files or network. It passed authentication/origin checks, OAuth state expiry/denial/replay, scope restriction, encrypted staging, cross-user finalization and proof replay protection, token-free status responses, revocation failure retention/success, proposal-only sync, repeated-message skipping and safe provider errors. It does not verify PostgreSQL RLS, Supabase gateway behavior or Google itself.

Build rerun on 2026-11-02: the first build failed with missing standard-library globals (Boolean/Object/CallableFunction/NewableFunction). macOS marked TypeScript library files as compressed/dataless. Reading all 95 existing library files restored those files, but the subsequent build remained stalled and was stopped. Production build is not verified in this run; the prior implementation run passed. Keep the project and node_modules downloaded locally, then rerun `npm run build`. Native Deno checks had already completed successfully; a redundant later recheck also stalled and was stopped. No functional test assertions failed. Disk check: initially 5.9 GiB available, approximately 5.6 GiB at the end. Only Deno was installed, with permission.

Lifecycle update: use the new transactional lifecycle RPCs and cleanup schedule described in [GMAIL_LIFECYCLE.md](GMAIL_LIFECYCLE.md). The previously passed hosted database tests did not include these two new migrations. They must be validated in JobDone Test after approval before production deployment.
