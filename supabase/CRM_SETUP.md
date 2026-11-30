# Companies + Researching — local implementation, not deployed

## Scope and preservation

- Companies: create, view and edit name, website, industry, location, careers page,
  products/research notes, and general notes.
- Pipeline: Researching first, followed by the original four application stages.
  The existing compact list is retained; research entries open company details.
- A company INSERT and its research entry are one database transaction. The
  research primary key is the company ID, so edits, retries and concurrent inserts
  of the same company ID cannot create a second entry. Duplicate names are allowed:
  different company records are different identities; no automatic name merging.
- Existing application rows, four-status constraint, imports and Gmail objects
  are not changed. No backfill or automatic import is performed.
- Researching is company-level, not a fake application. Moving research into a
  vacancy, linking existing applications to companies, people, and deleting
  companies are deliberately outside this first increment. Existing application
  creation, status changes, editing and deletion continue as before.
- Browser roles cannot directly insert/update/delete research entries, delete
  companies, or change a company's ID/owner/timestamps. Both new tables enforce RLS.
- Before the migration is applied, Companies reports unavailable; existing
  applications still load through their unchanged repository.

## Next steps — JobDone Test only

1. In Supabase, open **JobDone Test** and verify the dashboard project reference is
   `YOUR_TEST_PROJECT_REF`. Stop if the name or reference differs. Do not open the
   original project's SQL Editor for these steps.
2. Review and, after approval, execute only
   `supabase/migrations/202611060001_companies_research.sql` in that project's SQL
   Editor. It is additive and explicitly grants access, including for projects
   with automatic table exposure disabled. Keep RLS enabled. No Gmail migration
   or Edge Function deployment is required for this CRM increment.
3. Open `supabase/tests/companies.sql`. Replace its two UUID placeholders with the
   **user IDs**, not emails/passwords, of the confirmed disposable A/B accounts.
   Run it in JobDone Test. It uses random company IDs and a transaction ending in
   ROLLBACK. If any statement fails, issue ROLLBACK and investigate; do not interpret
   partial output as success. Existing applications are compared without updates.
4. For UI checks, create `.env.crm-test.local` at the project root (already ignored
   by Git), with these three variables. Enter the publishable key privately:

   ```dotenv
   CRM_TEST_EXPECTED_PROJECT_REF=YOUR_TEST_PROJECT_REF
   VITE_SUPABASE_URL=https://YOUR_TEST_PROJECT_REF.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=replace-with-JobDone-Test-publishable-key
   ```

   Do not edit `.env.local` or reuse a secret/service-role key. Run
   `npm run dev:crm:test` and visit `http://127.0.0.1:5174/`. This command refuses
   any other project URL and disables loading the normal `.env.local`. Sign in
   using a disposable JobDone Test account. Do not connect Gmail or approve a
   localStorage import.
5. Add a disposable company with **only its name**. Check one Researching row,
   open it, edit it repeatedly, refresh, sign out/in and check the count remains
   one. Verify all optional fields and notes survive edits. Check long text,
   keyboard/Escape handling and desktop/mobile layouts. Existing applications
   should retain their exact data, dates and statuses.
6. Repeat with user B; neither user should see the other's companies or research.
   Test a lost-response retry and simultaneous creates using the **same company
   UUID** in two authenticated requests: one INSERT succeeds, the other conflicts;
   there must be one company and one research entry. Two distinct UUIDs represent
   two separate company records and intentionally produce two entries.
7. UI-created records persist (unlike the rollback SQL test). Record their IDs.
   Clean up only those disposable company IDs in JobDone Test's dashboard; their
   research entries cascade away. Do not bulk-delete rows or alter applications.

## Local checks and limits

`npm run test:companies` covers validation, pipeline composition/preservation,
scoped repository operations, account guards, optimistic edits, lost-response
retries, redacted errors and migration structure. `npm run build` checks TypeScript
and the bundle. Existing local application/import tests provide regression checks.
No test above proves hosted RLS, trigger execution or actual database concurrency
until the manual JobDone Test steps are performed. No database tests or migrations
are automatically executed by the build or offline test scripts.

Keep the original Supabase project unchanged until Test passes and production rollout is
separately approved. This CRM work does not resolve the outstanding hosted Gmail
OAuth lifecycle/cron validation.
