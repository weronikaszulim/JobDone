import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lifecycleModel} from './support/gmail-lifecycle-model.ts';
let now=1000000;const tables:Record<string,any[]>={};const model=lifecycleModel(tables,()=>now);
const t=(op:string,p={})=>model.transition('a',op,p);
function pending(){t('begin',{state_hash:crypto.randomUUID()});const epoch=tables.gmail_lifecycle.find(r=>r.user_id==='a').epoch;t('stage',{epoch,proof_hash:'proof',refresh_cipher:'dummy',email:'fixture@example.invalid'});return epoch;}
const first=pending();const d=t('disconnect_begin');assert.equal(t('finish',{proof_hash:'proof'}),null);assert.equal(t('stage',{epoch:first,proof_hash:'late'}),null);
assert.equal(t('begin',{state_hash:'new'}),null);assert.equal(t('disconnect_begin'),null);
assert.equal(t('connection'),null);assert.ok(t('disconnect_finish',{epoch:d.epoch}));
const second=pending();assert.notEqual(first,second);assert.equal(t('disconnect_finish',{epoch:d.epoch}),null);assert.ok(t('finish',{proof_hash:'proof'}));
assert.equal(t('finish',{proof_hash:'proof'}),null);assert.equal(tables.gmail_audit.filter(r=>r.event==='connected').length,1);
const revoke=t('disconnect_begin');assert.equal(t('connection'),null);assert.equal(t('proposal',{epoch:second}),null);
t('disconnect_failed',{epoch:revoke.epoch});const retry=t('disconnect_begin');assert.notEqual(retry.epoch,revoke.epoch);assert.equal(t('disconnect_finish',{epoch:revoke.epoch}),null);assert.ok(t('disconnect_finish',{epoch:retry.epoch}));
pending();now+=300001;t('cleanup');assert.equal(tables.gmail_pending_connections.length,0);assert.equal(t('finish',{proof_hash:'proof'}),null);
now+=300000;t('cleanup');assert.equal(tables.gmail_oauth_states.length,0);
// Cleanup preserves active credentials and history, and does not touch another owner.
pending();t('finish',{proof_hash:'proof'});const active=JSON.stringify(tables.gmail_connections),audit=JSON.stringify(tables.gmail_audit);
model.transition('b','begin',{state_hash:'other'});now+=600001;t('cleanup');assert.equal(JSON.stringify(tables.gmail_connections),active);assert.equal(JSON.stringify(tables.gmail_audit),audit);assert.equal(tables.gmail_oauth_states.length,1);
model.transition('b','cleanup');assert.equal(tables.gmail_oauth_states.length,0);
const lease=t('disconnect_begin');now+=60001;const takeover=t('disconnect_begin');assert.notEqual(lease.epoch,takeover.epoch);assert.equal(t('disconnect_finish',{epoch:lease.epoch}),null);
const sql=readFileSync(new URL('../supabase/migrations/202611020003_gmail_lifecycle.sql',import.meta.url),'utf8');
for(const fragment of ['for update','skip locked','l.epoch is distinct from','expires_at<=now_at','phase=\'disconnecting\'','from public,anon,authenticated'])assert.ok(sql.includes(fragment));
const schedule=readFileSync(new URL('../supabase/migrations/202611020004_gmail_cleanup_schedule.sql',import.meta.url),'utf8');assert.ok(schedule.includes("'* * * * *'"));assert.ok(schedule.includes('select public.gmail_cleanup_expired()'));
console.log('PASS: lifecycle model interleavings, old-generation rejection, revocation retry/lease, expiry and preservation; migration lock/permission/schedule structure.');
console.log('Model and structure checks only. PostgreSQL concurrency and cron execution require separate database validation.');
