# JobDone Test: database security testing without Docker

Prepared locally only. Nothing here has been applied to a hosted database. No Google credentials, Gmail connection, Edge Function deployment or software installation is needed. Keep automatic table exposure OFF.

## One step at a time

1. In the Supabase dashboard, select **JobDone Test**. Check the project name AND project reference in its settings. Do not select the original JobDone project. The existing test users in the original project do not transfer here.
2. Open SQL Editor in **JobDone Test**. Once ready to change this TEST database, run these local migration files separately, in this order, checking success after each:
   - `supabase/migrations/202610300001_applications.sql`
   - `supabase/migrations/202611020001_gmail.sql`
   - `supabase/migrations/202611020002_explicit_permissions.sql`
   The first two create tables/functions and are not rerunnable. Stop on errors; do not delete existing objects to force a rerun. The third explicitly grants backend application access and removes direct browser access to trigger functions. Each file commits its own transaction. These instructions do NOT authorize the assistant to run them.
3. Run `supabase/tests/gmail/verify-permissions.sql` in that same SQL Editor. It is read-only, checks RLS/permissions and reveals no credentials or row contents. Expect a PASS notice or an error to investigate. Keep the Data API enabled and the `public` schema in its exposed schemas. This does NOT mean enabling automatic grants: the migrations grant only the required table/function access. The private token tables remain inaccessible to browser roles.
4. In **JobDone Test → Authentication → Users**, create two dedicated email/password test users and mark them confirmed. No real application records should exist in this test project. Do not insert users directly into `auth.users`; do not run the older `supabase/tests/gmail.sql` here.
5. Copy `supabase/tests/gmail/.env.example` to `supabase/tests/gmail/.env.local`. Enter the TEST project's URL, project reference, publishable key, backend secret key and the two test users' credentials privately in an editor. The backend key must begin `sb_secret_`; it is used ONLY by the Node test runner to create and clean disposable fixtures. User-security assertions use the publishable key plus real user sessions, never the backend key. Never use VITE_ for secrets, paste credentials into chat, or put them in the root `.env.local`. That root file continues pointing to your original app and is read ONLY to block its hostname. All test values are read from this dedicated file; ambient environment variables are ignored. The test configuration is Git-ignored.
6. Tell the assistant that the test project, migrations, two users and private configuration are ready, and explicitly approve running the database tests. The future command is `npm run test:gmail:database -- --run`. Without `--run`, the command does not read config or contact any server. The actual run WILL create disposable application/proposal/audit/dummy-token fixtures in JobDone Test; it cannot run with zero database writes.
7. Review PASS/FAIL results and cleanup verification. The runner refuses the original project's hostname, mismatched project references, identical test users and a non-empty application/Gmail test schema. It creates no users, migrations, functions or OAuth connections. Cleanup is limited to exact per-run IDs and owner IDs, including unexpected inserts if a denial test fails. Interrupted runs may leave fixtures; do not rerun or broadly delete data. Ask for exact-ID cleanup review first. Test users are retained.

## Coverage

Both user directions: proposal/history read isolation, foreign approval/dismissal denial, private credential/state table access denial, direct proposal/history modification denial, duplicate message constraint, concurrent repeat approval with one audit event, stale-update protection, dismissal without update, anonymous denial and exact-fixture cleanup. Dummy token strings are deliberately invalid and never used with Google. No localStorage import or real mailbox test is included.

The database runner is fail-fast and suppresses raw SDK/HTTP errors. No URLs, keys, emails, passwords, sessions or tokens are printed. Use `npm run test:gmail:target` for offline target-guard checks. A prepared runner is not proof that the hosted RLS policies work: actual database checks remain unrun until approved.

Supabase default-grant reference: https://supabase.com/docs/guides/api/securing-your-api
