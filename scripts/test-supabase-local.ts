import assert from 'node:assert/strict';
import { validateConfiguration } from '../src/integrations/supabase/client.ts';
import { parseLocalSnapshot, cloudImportId, migrateLocalApplications } from '../src/integrations/supabase/migrateLocal.ts';
const app = {id:'legacy-id',company:'Example',title:'Designer',url:'https://example.com/job',date:'2026-10-30',status:'To Apply'};
assert.equal(parseLocalSnapshot(null).length,0);
assert.deepEqual(parseLocalSnapshot(JSON.stringify([app,app])),[app]);
assert.throws(()=>parseLocalSnapshot('{bad'));
assert.throws(()=>parseLocalSnapshot(JSON.stringify([{...app,date:'2026-02-30'}])));
assert.throws(()=>parseLocalSnapshot(JSON.stringify([{...app,url:'javascript:alert(1)'}])));
assert.throws(()=>parseLocalSnapshot(JSON.stringify([app,{...app,title:'Different'}])));
assert.throws(()=>validateConfiguration(undefined,undefined));
assert.throws(()=>validateConfiguration('https://example.supabase.co','sb_secret_never-use'));
assert.throws(()=>validateConfiguration('https://example.supabase.co','eyJlegacy-jwt'));
assert.throws(()=>validateConfiguration('http://example.supabase.co','sb_publishable_test'));
assert.equal(validateConfiguration('https://example.supabase.co','sb_publishable_test').url,'https://example.supabase.co');
assert.equal(await cloudImportId('A',app.id),await cloudImportId('A',app.id));
assert.notEqual(await cloudImportId('A',app.id),await cloudImportId('B',app.id));
assert.match(await cloudImportId('A',app.id),/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
let raw = JSON.stringify([app]);
let mutations = 0;
const storage = {getItem:()=>raw,setItem:()=>{mutations++},removeItem:()=>{mutations++}} as unknown as Storage;
const snapshot = [{...app,id:await cloudImportId('A',app.id)}];
let rpcError: Error | null = null;
let corrupt = false;
let authId = 'A';
const client = {
  auth: {getUser:async()=>({data:{user:{id:authId}},error:null})},
  rpc:async()=>({data:[snapshot[0].id],error:rpcError}),
  from:(table:string)=>({select:()=>({eq:()=>({
    single:async()=>({data:{source_snapshot:snapshot,imported_ids:[snapshot[0].id]},error:null}),
    in:async()=>({data:corrupt?[]:[{id:snapshot[0].id,user_id:'A',company:app.company,job_title:app.title,job_url:app.url,status:app.status,created_at:'2026-10-30T12:00:00Z'}],error:null})
  })})})
} as unknown as Parameters<typeof migrateLocalApplications>[1];
assert.equal((await migrateLocalApplications('A',client,storage)).verified,true);
rpcError = new Error('Network failure');
await assert.rejects(migrateLocalApplications('A',client,storage));
rpcError = null; corrupt = true;
await assert.rejects(migrateLocalApplications('A',client,storage));
authId = 'B';
await assert.rejects(migrateLocalApplications('A',client,storage));
assert.equal(mutations,0);
assert.equal(raw,JSON.stringify([app]));
console.log('Local checks passed: configuration, validation, duplicate IDs, deterministic IDs, import verification, failure retention, account mismatch. No live Supabase tests were run.');
