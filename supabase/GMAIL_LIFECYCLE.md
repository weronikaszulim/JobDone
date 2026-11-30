# Gmail lifecycle hardening (local only)

No hosted migration, deployment, OAuth connection or Gmail request was performed for this change. Dashboard components and application data are unchanged.

## Migrations prepared

After the existing Gmail migrations, apply (only after approval, initially to JobDone Test):

1. `202611020003_gmail_lifecycle.sql`: private lifecycle row, per-owner transaction lock, versioned OAuth states and pending grants, atomic finalization/audit, disconnect lease/retry, version-checked proposal insertion and expiry cleanup function.
2. `202611020004_gmail_cleanup_schedule.sql`: enables Supabase's `pg_cron` extension and schedules `jobdone-gmail-expiry-cleanup` every minute. This SQL is not applied by any npm test. If extension creation/scheduling fails, the migration fails; do not claim scheduled cleanup is enabled.

Established connection rows are preserved on upgrade. Legacy in-flight states have no version and cannot be finalized by the new functions; their existing TTLs determine cleanup. Users must restart those connection attempts. The new functions require migration 003; do not mix old and new function deployments during active OAuth attempts. Neither function is currently deployed by this task.

## Concurrency guarantees implemented

All state transitions lock the same `gmail_lifecycle` row for the owner. Beginning a new authorization changes its version. A consumed Google callback must still have that version when staging credentials. Finalization consumes the proof, creates the connection, switches phase and appends audit in one transaction. If disconnect wins the lock, old callbacks/proofs cannot recreate the connection.

Disconnect invalidates pending attempts immediately and blocks sync/new authorization while Google revocation is outstanding. One revocation worker holds a 60-second lease; its HTTP timeout is 15 seconds. Failures retain encrypted established credentials for retry and release the lease. A crashed worker can be retried after the lease expires. Each lease gets a new version, so stale workers cannot remove a replacement connection. Durable connection deletion and disconnect audit are atomic. An already-running Google request cannot be recalled, but its old-version proposal cannot commit after disconnect.

Stale callbacks discard their newly received credentials rather than revoke them automatically: Google can revoke other tokens belonging to the same authorization, including a newer valid connection. Temporary-record cleanup deletes local encrypted credentials; it does not revoke Google's account-level grant. Use Disconnect for established grants or Google's account settings to revoke an abandoned grant. No credentials appear in responses or logs.

## Automatic expiry cleanup

The scheduled database function takes up to 500 eligible owners per minute, skips currently locked rows and retries on subsequent runs. It deletes only expired OAuth state and pending-token rows using database time. It also invalidates authorization attempts whose deadline passed. Active pending grants, established connections (including revocation retries), proposals, audit history and applications remain intact. Tombstone/version rows remain per user until account deletion.

The same expiry checks run inside lifecycle requests, so expired state/proofs are unusable even if cron is delayed or disabled. Deletion may occur later than the TTL if the project is paused, cron is unavailable, locks are held or more than 500 owners await cleanup. Monitor job execution in Supabase Cron after deployment; a configured schedule alone is not proof a job ran.

## Tests and remaining validation

Offline commands:
- `npm run test:gmail:lifecycle`: lifecycle model interleavings, version/lease/expiry behavior and migration structure.
- `npm run test:gmail:handlers`: actual Edge Function handler source with fake RPC/Google responses; delayed callback vs disconnect, parallel disconnects and both finish/disconnect orderings.
- Existing Gmail, target guard, Supabase-local, dashboard tests and `npm run build`.
- `deno check supabase/functions/gmail/index.ts supabase/functions/gmail-callback/index.ts`.

The RPC test double does NOT execute PostgreSQL. `supabase/tests/gmail/lifecycle.sql` is prepared for a future approved JobDone Test run, with a dedicated empty confirmed test-user UUID. It wraps fixtures in a rollback transaction and checks the real SQL transitions, grants, expiry, durable-data preservation and job registration. It is deliberately not wired to an npm command that could contact a database accidentally. Real concurrent database sessions and actual cron execution still require validation in the test project; model interleavings do not prove database lock behavior. Existing previously passed hosted security tests apply to the earlier migration set and must be rerun after these migrations.

Next step: review and approve applying ONLY the two new migrations to JobDone Test, then run the SQL/concurrent-session and scheduled-cleanup checks there. No original-project migration, Edge Function deployment or mailbox connection is needed for those database checks.
