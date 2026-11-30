# Supabase preparation and activation checklist

## Current state

The dashboard is now connected to Supabase after sign-in. Its existing design and statuses are preserved. The app includes email/password sign-in and sign-up, confirmation-email messaging, session restoration, and sign-out. No additional SQL migration is needed for activation.

Local applications are detected after login but never imported automatically. The dialog identifies the destination account and requires explicit checkbox confirmation and an Import applications click. Choosing Not now preserves the backup and leaves a Review import option. Original localStorage data is always retained. See the project README for a safe personal-account walkthrough.

Local safety checks and authenticated CRUD/RLS regression tests passed. The latest regression run explicitly disabled import requests; disposable import behavior passed in the earlier integration run. A personal sign-up email/confirmation round trip and full browser CRUD walkthrough still need user verification.

## 1. Create/configure the project

Use a development Supabase project first. In Supabase dashboard, select the project. Open **SQL Editor → New query**. Paste the entire contents of `supabase/migrations/202610300001_applications.sql` and click **Run**. This migration is transactional and intended to run once on a project without these tables. Do not delete existing tables to rerun it; if a table already exists, stop and reconcile its schema.

Open **Database → Tables** (or Table Editor) and confirm `applications` and `local_import_receipts` exist. Run `supabase/verify.sql` in SQL Editor: both tables must have RLS enabled/forced, the four applications policies must be present, and the import function must be SECURITY INVOKER. SQL Editor is privileged; passing SQL Editor queries is not evidence that RLS works for actual users.

## 2. Configure email/password Auth

Open **Authentication → Sign In / Providers → Email** (some dashboard versions label this Providers). Enable Email and email/password sign-in. Keep **Confirm email** enabled. Enable new-user sign-ups if you want self-registration. Set a strong password policy (at least 12 characters recommended).

Under **Authentication → URL Configuration** set:

- Site URL: `http://127.0.0.1:5173`
- Allowed redirect URL: `http://127.0.0.1:5173/`

Use the same hostname and port as the existing app; localStorage is origin-specific. The client uses PKCE, so email confirmation must finish in the same browser profile that initiated sign-up. The app initializes the Supabase client on return so it can exchange the confirmation code. Do not add wildcard production redirects. Before real users, configure **Authentication → Email → SMTP Settings** with your email provider; the default sender has restricted recipients/rate limits.

## 3. Set local environment variables

Open the project's **Connect** dialog to copy Project URL; alternatively use **Settings → Data API**. Open **Settings → API Keys** and copy the **publishable** key beginning `sb_publishable_`. Create one there if needed. Do not copy a secret key, database password, or legacy service_role key.

In the JobDone project folder, copy `.env.example` to `.env.local`, then fill it in locally:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
```

Do not send credentials in chat. All `VITE_` variables are public browser configuration; security comes from user authentication and RLS. `.env.local` and `.env.test.local` are Git-ignored. Restart Vite after changes:

```sh
npm run dev
```

## 4. Run checks before activation

Local checks (no credentials required):

```sh
npm run test:supabase
npm run build
```

Live checks: in **Authentication → Users → Add user → Create new user**, create two dedicated, confirmed test users in your development project. Use fresh users with no applications/import receipts; these are only test identities. Keep normal sign-up email confirmation enabled. Create `.env.test.local` alongside `.env.local`:

```dotenv
TEST_USER_A_EMAIL=your-first-test-user-email
TEST_USER_A_PASSWORD=your-first-test-user-password
TEST_USER_B_EMAIL=your-second-test-user-email
TEST_USER_B_PASSWORD=your-second-test-user-password
```

These names deliberately have no `VITE_` prefix. They are only read by the Node test process. Run with Node 24:

```sh
npm run test:supabase:live
```

The harness uses only the publishable key and password sessions. It tests sign-in, refresh, sign-out, SELECT/INSERT/UPDATE/DELETE, anonymous denial, cross-user reads/writes/deletes, ownership transfer denial, account mismatch, transaction rollback, import readback, deduplication and no resurrection after deletion. It creates and removes only its own test application IDs. A one-time receipt remains for test user A by design. For another run use a fresh test user A (or remove that dedicated test identity through Auth dashboard after reviewing it). Never run the harness with your personal account. It does not test the sign-up confirmation email/browser callback; test those separately when the auth entry flow is connected.

For a regression run without any imports, use `npm run test:supabase:live -- --skip-import`. Complete a personal sign-up/confirmation round trip and dashboard CRUD check in your browser before relying on the app for your full job search.

## 5. Import safety and data mapping

`migrateLocalApplications(expectedUserId)` is an explicit operation for a selected signed-in account; it is not called automatically. It validates the entire `jobdone.applications.v1` payload first. Identical duplicate IDs collapse; conflicting duplicate IDs stop the import. Deterministic user-scoped UUIDs preserve source identity without collisions between users. Similar jobs with distinct IDs remain separate; there is no fuzzy merging that could discard intentional applications.

The server serializes concurrent imports per user and inserts every application plus one durable receipt in a single transaction under RLS. Any invalid row or ID collision aborts the whole transaction. Retries return the existing receipt without creating or overwriting rows. A different snapshot after completion is rejected for manual reconciliation. An exact retry after cloud edits/deletions never recreates data; readback detects the discrepancy and stops.

After insertion the client reads the receipt and each imported row back through RLS and compares the original fields, then checks the current account and local snapshot again. It never deletes or modifies localStorage, even on success. Back up the original browser data before eventual activation. Once imported and verified, stop local writes when switching to cloud; this is a one-time migration, not a sync mechanism. A second browser with different local data requires deliberate reconciliation rather than another automatic import.

Mapping:

- company → company, title → job_title, url → job_url; status unchanged.
- The existing date means **Date added**, so it maps to created_at at noon UTC on that date. `toDashboardApplication` retains its calendar date.
- applied_at stays NULL because an application date cannot be inferred from Date added.
- location and notes default to empty strings; updated_at is server-managed.

## References

- https://supabase.com/docs/guides/getting-started/api-keys
- https://supabase.com/docs/guides/auth/passwords
- https://supabase.com/docs/guides/auth/redirect-urls
- https://supabase.com/docs/guides/database/postgres/row-level-security
