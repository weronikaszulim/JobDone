// Explicitly authorized JobDone Test only. Never uses a backend key or Gmail tables.
import {readFileSync,writeFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
for(const name of ['log','info','warn','error','debug','dir','trace'])console[name]=()=>{};
const report=s=>process.stdout.write(s+'\n');
const assert=ok=>{if(!ok)throw new Error('ASSERTION');};
const must=r=>{if(r.error)throw new Error('REQUEST');return r.data;};
const users=[],apps=[],events=[];let stage='Configuration',failed=false;
const test=async(label,fn)=>{stage=label;await fn();report('PASS: '+label);};
async function main(){
 if(!process.argv.includes('--run')){report('SKIPPED: explicit --run required.');return;}
 const c=parseEnv(readFileSync(new URL('../supabase/tests/gmail/.env.local',import.meta.url),'utf8'));
 const original=parseEnv(readFileSync(new URL('../.env.local',import.meta.url),'utf8'));
 assert(/^[a-z0-9]{20}$/.test(c.GMAIL_TEST_EXPECTED_PROJECT_REF || ''));
 const target=`https://${c.GMAIL_TEST_EXPECTED_PROJECT_REF}.supabase.co`;
 assert(new URL(c.GMAIL_TEST_URL).origin===target && new URL(c.GMAIL_TEST_URL).pathname==='/' && !new URL(c.GMAIL_TEST_URL).username && !new URL(c.GMAIL_TEST_URL).password && !new URL(c.GMAIL_TEST_URL).search && !new URL(c.GMAIL_TEST_URL).hash);
 assert(new URL(original.VITE_SUPABASE_URL).hostname!==new URL(target).hostname);
 assert(c.GMAIL_TEST_PUBLISHABLE_KEY?.startsWith('sb_publishable_'));
 assert(c.GMAIL_TEST_USER_A_EMAIL?.toLowerCase()!==c.GMAIL_TEST_USER_B_EMAIL?.toLowerCase());
 const {createClient}=await import('@supabase/supabase-js');
 const create=()=>createClient(target,c.GMAIL_TEST_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>{assert(new URL(typeof input==='string'?input:input.url||input.toString()).origin===target);return fetch(input,{...init,redirect:'error',signal:AbortSignal.timeout(20000)});}}});
 report('PASS: exact approved project reference; production target excluded; publishable key only.');
 try{
 for(const label of ['A','B'])await test(`User ${label} authentication`,async()=>{const client=create();const data=must(await client.auth.signInWithPassword({email:c[`GMAIL_TEST_USER_${label}_EMAIL`],password:c[`GMAIL_TEST_USER_${label}_PASSWORD`]}));assert(data.user?.id);users.push({label,client,id:data.user.id});});
 assert(users[0].id!==users[1].id);
 // IDs only, no passwords or tokens. Used to parameterize the rollback SQL test.
 writeFileSync('/private/tmp/jobdone-organizer-test-users.json',JSON.stringify(users.map(({id})=>id)),{mode:0o600});
 for(const u of users)await test(`User ${u.label} creates linked all-day event`,async()=>{
  const app=crypto.randomUUID();apps.push(app);must(await u.client.from('applications').insert({id:app,user_id:u.id,company:'Disposable organizer API test',job_title:'Test fixture',status:'To Apply'}));
  const event=crypto.randomUUID();events.push(event);u.app=app;u.event=event;
  must(await u.client.from('calendar_events').insert({id:event,user_id:u.id,title:'Disposable calendar API test',event_type:'Deadline',event_date:'2026-12-01',all_day:true,application_id:app}));
  const row=must(await u.client.from('calendar_events').select('*').eq('id',event).single());assert(row.application_id===app&&row.all_day&&row.start_at===null);u.version=row.updated_at;
 });
 for(const [i,u] of users.entries()){
  const other=users[1-i];
  await test(`User ${u.label} cannot read, update or delete the other user's event`,async()=>{
   assert(must(await u.client.from('calendar_events').select('id').eq('id',other.event)).length===0);
   assert(must(await u.client.from('calendar_events').update({notes:'Unauthorized'}).eq('id',other.event).select('id')).length===0);
   assert(must(await u.client.from('calendar_events').delete().eq('id',other.event).select('id')).length===0);
  });
  await test(`User ${u.label} cannot link to the other user's application or spoof ownership`,async()=>{
   assert(!!(await u.client.from('calendar_events').update({application_id:other.app}).eq('id',u.event)).error);
   const forged=crypto.randomUUID();events.push(forged);
   assert(!!(await u.client.from('calendar_events').insert({id:forged,user_id:other.id,title:'Disposable forbidden fixture',event_type:'Other',event_date:'2026-12-01'})).error);
   assert(!!(await u.client.from('calendar_events').update({user_id:other.id}).eq('id',u.event)).error);
  });
  await test(`User ${u.label} edits to a timed interview; stale edits and invalid times rejected`,async()=>{
   const row=must(await u.client.from('calendar_events').update({title:'Disposable updated interview',event_type:'Video interview',all_day:false,start_at:'2026-12-01T10:00:00Z',end_at:'2026-12-01T11:00:00Z'}).eq('id',u.event).eq('updated_at',u.version).select('*').single());
   assert(row.title==='Disposable updated interview'&&row.start_at&&row.end_at&&row.application_id===u.app);
   assert(must(await u.client.from('calendar_events').update({notes:'Stale overwrite'}).eq('id',u.event).eq('updated_at',u.version).select('id')).length===0);
   assert(!!(await u.client.from('calendar_events').update({end_at:'2026-12-01T09:00:00Z'}).eq('id',u.event)).error);
  });
 }
 await test('Anonymous calendar access denied',async()=>{const anon=create();assert(!!(await anon.from('calendar_events').select('id').limit(1)).error);});
 for(const u of users)await test(`User ${u.label} deletes own disposable event`,async()=>{assert(must(await u.client.from('calendar_events').delete().eq('id',u.event).eq('user_id',u.id).select('id')).length===1);});
 }catch{failed=true;report('FAIL: '+stage+' (details suppressed to protect credentials).');}
 finally{
  let clean=true;
  // Exact randomly allocated IDs only, across both dedicated users for failed-denial cleanup.
  for(const u of users)for(const [table,ids] of [['calendar_events',events],['applications',apps]])for(const id of ids){try{must(await u.client.from(table).delete().eq('id',id));}catch{clean=false;}}
  for(const u of users)for(const [table,ids] of [['calendar_events',events],['applications',apps]])for(const id of ids){try{assert(must(await u.client.from(table).select('id').eq('id',id)).length===0);}catch{clean=false;}}
  report((clean?'PASS':'FAIL')+': exact-ID disposable fixture cleanup verified with both users.');
  if(!clean||failed)process.exitCode=1;
 }
}
main().catch(()=>{report('STOP: configuration or connection could not be safely verified. No credential values displayed.');process.exitCode=1;});
