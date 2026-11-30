// Opt-in hosted test runner. No migrations, deployments, OAuth or Gmail requests.
import type {SupabaseClient} from '@supabase/supabase-js';
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {validateTestTarget} from './gmail-test-config.ts';
for(const name of ['log','info','warn','error','debug','dir','trace'] as const)console[name]=()=>{};
const report=(s:string)=>process.stdout.write(s+'\n');
const requireTrue=(ok:unknown)=>{if(!ok)throw new Error('ASSERTION_FAILED');};
const must=(r:any)=>{if(r.error)throw new Error('REQUEST_FAILED');return r.data;};
const runId=crypto.randomUUID(),marker=`Gmail security test ${runId}`;
const fixtureCipher=`NOT_A_TOKEN_${runId}`;
const users:{id:string;client:SupabaseClient;label:string}[]=[];
const fixtures:{id:string;app:string;owner:string;message:string}[]=[];
const extraProposals:{id:string;owner:string}[]=[];
let admin:SupabaseClient|undefined,stage='Configuration',writes=false;
const configPath=new URL('../supabase/tests/gmail/.env.local',import.meta.url);
const originalPath=new URL('../.env.local',import.meta.url);
const test=async(label:string,fn:()=>Promise<void>)=>{stage=label;await fn();report('PASS: '+label);};
async function main(){
 if(!process.argv.includes('--run')){report('NOT RUN: requires explicit --run after test-project setup and approval. No configuration read or network requests.');return;}
 // Read exact files only; never inherit production or shell credentials.
 const c=parseEnv(readFileSync(configPath,'utf8'));
 const original=parseEnv(readFileSync(originalPath,'utf8'));
 const url=validateTestTarget(c,original.VITE_SUPABASE_URL);
 const {createClient}=await import('@supabase/supabase-js');
 const create=(key:string)=>createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(20000)})}});
 admin=create(c.GMAIL_TEST_SECRET_KEY);const anonymous=create(c.GMAIL_TEST_PUBLISHABLE_KEY);
 for(const label of ['A','B'])await test(`User ${label} authentication`,async()=>{
  const client=create(c.GMAIL_TEST_PUBLISHABLE_KEY);
  const session=must(await client.auth.signInWithPassword({email:c[`GMAIL_TEST_USER_${label}_EMAIL`],password:c[`GMAIL_TEST_USER_${label}_PASSWORD`]}));
  users.push({client,id:session.user.id,label});
 });
 requireTrue(users[0].id!==users[1].id);
 await test('Empty isolated-project preflight',async()=>{
  for(const table of ['applications','gmail_proposals','gmail_audit','gmail_connections','gmail_pending_connections','gmail_oauth_states']){
   const rows=must(await admin!.from(table).select('*').limit(1));requireTrue(rows.length===0);
  }
 });
 writes=true;
 for(const u of users){
  // Every ID is registered BEFORE its request, so ambiguous failures can be cleaned up.
  for(let n=0;n<3;n++){
   const f={id:crypto.randomUUID(),app:crypto.randomUUID(),owner:u.id,message:`${runId}-${u.label}-${n}`};fixtures.push(f);
   const row=must(await u.client.from('applications').insert({id:f.app,user_id:u.id,company:marker,job_title:'Disposable test role',status:'To Apply'}).select('updated_at').single());
   must(await admin.from('gmail_proposals').insert({id:f.id,user_id:u.id,message_id:f.message,application_id:f.app,company:marker,job_title:'Disposable test role',previous_status:'To Apply',proposed_status:'Applied',expected_updated_at:row.updated_at,reason:marker}));
  }
  must(await admin.from('gmail_connections').insert({user_id:u.id,email:'fixture@example.invalid',refresh_cipher:fixtureCipher}));
  must(await admin.from('gmail_pending_connections').insert({proof_hash:`${runId}-${u.label}`,user_id:u.id,email:'fixture@example.invalid',refresh_cipher:fixtureCipher,expires_at:new Date(Date.now()+600000).toISOString()}));
  must(await admin.from('gmail_oauth_states').insert({state_hash:`${runId}-${u.label}`,user_id:u.id,expires_at:new Date(Date.now()+600000).toISOString()}));
 }
 for(const u of users){
  const own=fixtures.filter(f=>f.owner===u.id),other=fixtures.find(f=>f.owner!==u.id)!;
  await test(`User ${u.label}: own visibility and other-user isolation`,async()=>{
   const rows=must(await u.client.from('gmail_proposals').select('id,user_id'));requireTrue(rows.length===3&&rows.every((r:any)=>r.user_id===u.id));
   const history=must(await u.client.from('gmail_audit').select('user_id'));requireTrue(history.length===3&&history.every((r:any)=>r.user_id===u.id));
   for(const approve of [true,false])requireTrue(!!(await u.client.rpc('review_gmail_proposal',{proposal:other.id,approve})).error);
  });
  await test(`User ${u.label}: private tables and direct writes denied`,async()=>{
   for(const table of ['gmail_connections','gmail_pending_connections','gmail_oauth_states']){
    requireTrue(!!(await u.client.from(table).select('*')).error);
    const privateRow=must(await admin!.from(table).select('*').eq('user_id',u.id).single());
    requireTrue((await u.client.from(table).insert(privateRow)).error?.code==='42501');
    const unchanged=table==='gmail_connections'?{refresh_cipher:privateRow.refresh_cipher}:{expires_at:privateRow.expires_at};
    requireTrue((await u.client.from(table).update(unchanged).eq('user_id',u.id)).error?.code==='42501');
    requireTrue(!!(await u.client.from(table).delete().eq('user_id',u.id)).error);
   }
   for(const id of [own[0].id,other.id]){
    requireTrue(!!(await u.client.from('gmail_proposals').update({state:'approved'}).eq('id',id)).error);
    requireTrue(!!(await u.client.from('gmail_proposals').delete().eq('id',id)).error);
   }
   const row=must(await admin!.from('gmail_proposals').select('*').eq('id',own[0].id).single());
   const forgedId=crypto.randomUUID();extraProposals.push({id:forgedId,owner:u.id});
   const denied=await u.client.from('gmail_proposals').insert({...row,id:forgedId,message_id:`forged-${runId}`});requireTrue(denied.error?.code==='42501');
   requireTrue(!!(await u.client.from('gmail_audit').update({event:'forged'}).eq('proposal_id',own[0].id)).error);
   requireTrue(!!(await u.client.from('gmail_audit').delete().eq('proposal_id',own[0].id)).error);
   requireTrue((await u.client.from('gmail_audit').insert({user_id:u.id,proposal_id:own[0].id,event:'forged'})).error?.code==='42501');
  });
  await test(`User ${u.label}: duplicate source messages rejected`,async()=>{
   const row=must(await admin!.from('gmail_proposals').select('*').eq('id',own[0].id).single());
   const duplicateId=crypto.randomUUID();extraProposals.push({id:duplicateId,owner:u.id});
   requireTrue((await admin!.from('gmail_proposals').insert({...row,id:duplicateId})).error?.code==='23505');
  });
  await test(`User ${u.label}: concurrent approval is atomic and idempotent`,async()=>{
   const f=own[0];
   const results=await Promise.all([1,2].map(()=>u.client.rpc('review_gmail_proposal',{proposal:f.id,approve:true})));
   for(const r of results)requireTrue(must(r)==='approved');
   requireTrue(must(await u.client.from('applications').select('status').eq('id',f.app).single()).status==='Applied');
   const events=must(await u.client.from('gmail_audit').select('id').eq('proposal_id',f.id).eq('event','approved'));requireTrue(events.length===1);
  });
  await test(`User ${u.label}: stale and dismissed proposals cannot update applications`,async()=>{
   must(await u.client.from('applications').update({status:'Next Steps'}).eq('id',own[1].app));
   requireTrue(must(await u.client.rpc('review_gmail_proposal',{proposal:own[1].id,approve:true}))==='stale');
   requireTrue(must(await u.client.from('applications').select('status').eq('id',own[1].app).single()).status==='Next Steps');
   requireTrue(must(await u.client.rpc('review_gmail_proposal',{proposal:own[2].id,approve:false}))==='dismissed');
   requireTrue(must(await u.client.rpc('review_gmail_proposal',{proposal:own[2].id,approve:true}))==='dismissed');
   requireTrue(must(await u.client.from('applications').select('status').eq('id',own[2].app).single()).status==='To Apply');
  });
 }
 await test('Anonymous access denied',async()=>{
  for(const table of ['gmail_proposals','gmail_audit','gmail_connections','gmail_pending_connections','gmail_oauth_states'])requireTrue(!!(await anonymous.from(table).select('*')).error);
  requireTrue(!!(await anonymous.rpc('review_gmail_proposal',{proposal:fixtures[0].id,approve:true})).error);
 });
}
async function cleanup(){
 if(!writes||!admin)return;
 let failed=false;
 for(const p of extraProposals){
  for(const [table,column] of [['gmail_proposals','id'],['gmail_audit','proposal_id']]){try{must(await admin.from(table).delete().eq(column,p.id).eq('user_id',p.owner));requireTrue(must(await admin.from(table).select(column).eq(column,p.id).eq('user_id',p.owner)).length===0);}catch{failed=true;}}
 }
 for(const f of fixtures){
  for(const [table,column,value] of [['gmail_proposals','id',f.id],['gmail_audit','proposal_id',f.id],['applications','id',f.app]]){
   try{must(await admin.from(table).delete().eq(column,value).eq('user_id',f.owner));requireTrue(must(await admin.from(table).select(column).eq(column,value).eq('user_id',f.owner)).length===0);}catch{failed=true;}
  }
 }
 for(const u of users)for(const [table,column,value] of [['gmail_connections','refresh_cipher',fixtureCipher],['gmail_pending_connections','proof_hash',`${runId}-${u.label}`],['gmail_oauth_states','state_hash',`${runId}-${u.label}`]]){
  try{must(await admin.from(table).delete().eq(column,value).eq('user_id',u.id));requireTrue(must(await admin.from(table).select('user_id').eq(column,value).eq('user_id',u.id)).length===0);}catch{failed=true;}
 }
 report(failed?'FAIL: exact-fixture cleanup incomplete; do not rerun until reviewed.':'PASS: exact-fixture cleanup verified');if(failed)process.exitCode=1;
}
try{await main();}catch{process.exitCode=1;report('FAIL: '+stage+' (details suppressed to protect credentials). Remaining tests skipped.');}
finally{await cleanup();for(const u of users){try{await u.client.auth.signOut({scope:'local'});}catch{/* No secrets in diagnostics. */}}}
