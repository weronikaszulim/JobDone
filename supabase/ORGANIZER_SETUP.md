# Home, People and Calendar — review before enabling

Validated on 2026-11-07 in JobDone Test (`YOUR_TEST_PROJECT_REF`). The organizer
migration is applied there and live API plus rollback SQL security tests passed.
The same tested migration has subsequently been applied and verified in production
with explicit approval. Do not rerun it in either project. No Gmail connection was
used. Detailed operational reports are retained privately and excluded from this repository.

## Next steps in JobDone Test

1. Open the Supabase dashboard and confirm the project name is **JobDone Test**.
   Do not run this in the original JobDone project.
2. Confirm `companies` and `company_research` already exist. If not, separately
   review and apply `migrations/202611060001_companies_research.sql` in Test first.
   Do not rerun an already applied migration.
3. Review `migrations/202611070001_people_calendar.sql`. It adds only `people`,
   `calendar_events`, their indexes, owner-only policies and update triggers.
   It explicitly grants authenticated access even when automatic exposure is off.
   It does not alter applications, companies, imports or Gmail objects.
4. After approving that migration, apply it in **JobDone Test only**.
5. Open `tests/organizer.sql`, replace only the two placeholder UUIDs with your
   confirmed disposable Test user IDs, and run it in Test's SQL Editor. No
   passwords or keys belong in that SQL. It tests both directions of isolation,
   own CRUD, foreign-owner links, ownership/version protection, anonymous access,
   event timing constraints and application deletion preserving the event.
   The script ends in ROLLBACK; if interrupted or failed, run ROLLBACK before retrying.
6. For browser testing against Test, use a separately configured local Vite mode
   with Test's public URL/publishable key. Do not overwrite the root `.env.local`.
   Configuration/target verification is a separate step before running live tests.
   Sign in with a disposable account, add/edit/delete one contact and both an
   all-day deadline and a timed interview. Refresh, then sign out/in to verify
   persistence. Confirm the second account cannot see them.
7. Check Home's counts/recent updates and upcoming events. Check changing month,
   opening events, multi-day end times, timezone display, link selection and errors.
   Delete only the disposable records you created during this manual UI test.
8. Only after those tests pass should the migration be reviewed for production.
   Nothing here grants approval to apply it there or deploy the app.

## Behavior and limits

- People and Calendar show a setup/error state and disable creation when their
  table cannot be read. They do not silently use localStorage or invented data.
- Existing applications have no structured interview/deadline fields to reuse.
  `applied_at` remains an application date; notes are never parsed into events.
- All-day events retain their literal date. Timed events store UTC instants and
  display in the browser's timezone. Invalid spring-forward local times are rejected.
  Ambiguous autumn clock-change times use the browser's earlier occurrence.
- Update/delete requests include the previous `updated_at`; stale edits fail.
- Deleting an application unlinks its events rather than deleting them.
- Logos are best-effort site favicons. They may fail or be generic, in which case
  initials remain. Known company websites take precedence; job-board/ATS domains
  are excluded. Known employer domains and exact known ATS company slugs can fill
  an empty company name. Unknown employers still require manual confirmation/entry.
  Images are requested directly from the website with no referrer, no keys and no
  job URL query string. This reveals the viewer's IP to that website, like any image.
- No contact emails, reminders, external calendars, enrichment services or Gmail
  operations are introduced.

## Local checks

`npm run test:organizer` covers validation, timezone-safe dates, upcoming events,
conservative logo selection and migration structure. `npm run test:kanban:browser`
uses in-memory fixtures, an isolated installed Chrome profile and blocked HTTPS;
it covers the original board/list and new organizer CRUD. Neither proves hosted RLS.
The SQL security test above passed in JobDone Test on 2026-11-07. Revalidation is
required after any migration changes; do not rerun the already-applied migration.
