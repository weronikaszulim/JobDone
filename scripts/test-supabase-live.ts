// Uses dedicated confirmed test accounts only. Never logs credentials or raw errors.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { validateConfiguration } from '../src/integrations/supabase/client.ts';
import { createAuthService } from '../src/integrations/supabase/auth.ts';
import { createCloudApplications } from '../src/integrations/supabase/applications.ts';
import { migrateLocalApplications, cloudImportId } from '../src/integrations/supabase/migrateLocal.ts';

// SDK diagnostics and assertion objects must never reach the terminal.
for (const method of ['log','info','warn','error','debug','dir','trace'] as const) console[method] = () => {};
const report = (state: string, label: string, code = '') => process.stdout.write(`${state}: ${label}${code ? ` [${code}]` : ''}\n`);
let failed = 0;
function requireTrue(value: unknown) { if (!value) throw new Error('CHECK_FAILED'); }
function safeCode(error: unknown) {
  const code = (error as {code?: unknown})?.code;
  return ['42501','23514','23505','23502','P0001','PGRST202','PGRST205','invalid_credentials','email_not_confirmed'].includes(String(code)) ? String(code) : 'check_or_request_failed';
}
async function check(label: string, action: () => Promise<void>) {
  try { await action(); report('PASS', label); return true; }
  catch (error) { failed++; report('FAIL',label,safeCode(error)); return false; }
}
function env(name: string) {
  const value = process.env[name];
  if (!value || value.includes('replace-with-') || value.endsWith('@example.com')) throw new Error('CONFIG');
  return value;
}
const runId = crypto.randomUUID();
const marker = `JobDone disposable ${runId}`;
const tracked = new Set<string>();
const allocate = () => { const id=crypto.randomUUID(); tracked.add(id); return id; };
const clients: SupabaseClient[] = [];
const users: {client: SupabaseClient; id: string; label: string; rowId: string}[] = [];
let stage = 'Configuration';
let receiptCreated = false;
async function main() {
  const config = validateConfiguration(env('VITE_SUPABASE_URL'),env('VITE_SUPABASE_PUBLISHABLE_KEY'));
  const credentials = ['A','B'].map(name=>({email:env(`TEST_USER_${name}_EMAIL`),password:env(`TEST_USER_${name}_PASSWORD`)}));
  requireTrue(credentials[0].email.toLowerCase() !== credentials[1].email.toLowerCase());
  report('PASS','Required configuration present; values suppressed');
  for (let i=0;i<3;i++) clients.push(createClient(config.url,config.key,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(20000)})},
  }));
  for(let i=0;i<2;i++) {
    stage=`User ${i===0?'A':'B'} authentication`;
    const data=await createAuthService(clients[i]).signIn(credentials[i].email,credentials[i].password);
    users.push({client:clients[i],id:data.user.id,label:i===0?'A':'B',rowId:allocate()});
    report('PASS',stage);
  }
  requireTrue(users[0].id !== users[1].id);
  // Refuse all writes if these accounts contain existing application data.
  stage='Disposable-account preflight';
  for(const user of users) {
    const result=await user.client.from('applications').select('id').limit(1);
    if(result.error) throw result.error;
    requireTrue(result.data.length===0);
  }
  report('PASS',stage);
  const input={company:marker,job_title:'Disposable test role',job_url:'https://example.com/job',location:'Test',status:'To Apply',applied_at:null,notes:'Disposable integration test'};
  for(const user of users) {
    const created=await check(`User ${user.label} creates own application`,async()=>{
      const result=await user.client.from('applications').insert({...input,id:user.rowId,user_id:user.id}).select('id,user_id').single();
      if(result.error) throw result.error;
      requireTrue(result.data.id===user.rowId && result.data.user_id===user.id);
    });
    if(!created) throw new Error('CREATE_FAILED');
    await check(`User ${user.label} reads own application`,async()=>{
      const rows=await createCloudApplications(user.client).list();
      requireTrue(rows.some(row=>row.id===user.rowId && row.company===marker));
    });
    await check(`User ${user.label} updates own application`,async()=>{
      const row=await createCloudApplications(user.client).update(user.rowId,{status:'Applied',notes:'Updated disposable test'});
      requireTrue(row.status==='Applied' && row.notes==='Updated disposable test');
      const read=await user.client.from('applications').select('status,notes').eq('id',user.rowId).single();
      if(read.error) throw read.error;
      requireTrue(read.data.status==='Applied' && read.data.notes==='Updated disposable test');
    });
  }
  for(let i=0;i<users.length;i++) {
    const user=users[i];
    await check(`User ${user.label} data persists after a fresh sign-in`,async()=>{
      const fresh=createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      try {
        await createAuthService(fresh).signIn(credentials[i].email,credentials[i].password);
        const read=await fresh.from('applications').select('id,status').eq('id',user.rowId).single();
        if(read.error) throw read.error;
        requireTrue(read.data.id===user.rowId && read.data.status==='Applied');
      } finally { await fresh.auth.signOut({scope:'local'}); }
    });
    await check(`User ${user.label} date edits persist and stale writes are blocked`,async()=>{
      const repo=createCloudApplications(user.client,user.id);
      const before=(await repo.list()).find(row=>row.id===user.rowId)!;
      const edited=await repo.update(user.rowId,{created_at:'2026-10-29T12:00:00.000Z'},before.updated_at);
      requireTrue(edited.created_at.slice(0,10)==='2026-10-29');
      let blocked=false;
      try { await repo.update(user.rowId,{company:'Must not overwrite'},before.updated_at); }
      catch(e) {blocked=(e as {code?:string}).code==='PGRST116';}
      requireTrue(blocked);
      const after=(await repo.list()).find(row=>row.id===user.rowId)!;
      requireTrue(after.company===marker && after.created_at.slice(0,10)==='2026-10-29');
    });
  }
  for(const [attacker,owner] of [[users[0],users[1]],[users[1],users[0]]]) {
    const label=`User ${attacker.label} cannot access User ${owner.label}`;
    await check(`${label}: SELECT`,async()=>{
      const result=await attacker.client.from('applications').select('id').eq('id',owner.rowId);
      if(result.error) throw result.error; requireTrue(result.data.length===0);
    });
    for(const operation of ['UPDATE','DELETE']) await check(`${label}: ${operation}`,async()=>{
      const query=operation==='UPDATE'?attacker.client.from('applications').update({notes:'Unauthorized test write'}):attacker.client.from('applications').delete();
      const result=await query.eq('id',owner.rowId).select('id');
      if(result.error) throw result.error; requireTrue(result.data.length===0);
      const verify=await owner.client.from('applications').select('notes').eq('id',owner.rowId).single();
      if(verify.error) throw verify.error; requireTrue(verify.data.notes==='Updated disposable test');
    });
    await check(`${label}: forged INSERT`,async()=>{
      const result=await attacker.client.from('applications').insert({...input,id:allocate(),user_id:owner.id});
      requireTrue(result.error?.code==='42501');
    });
    await check(`User ${attacker.label} cannot transfer ownership to User ${owner.label}`,async()=>{
      const result=await attacker.client.from('applications').update({user_id:owner.id}).eq('id',attacker.rowId);
      requireTrue(result.error?.code==='42501');
    });
  }
  await check('Anonymous SELECT/INSERT denied',async()=>{
    const read=await clients[2].from('applications').select('id').eq('id',users[0].rowId);
    requireTrue(read.error?.code==='42501' || (!read.error && read.data.length===0));
    const insert=await clients[2].from('applications').insert({...input,id:allocate(),user_id:users[0].id});
    requireTrue(insert.error?.code==='42501');
  });
  const a=users[0], b=users[1];
  stage='Import receipt preflight';
  const receipts=await a.client.from('local_import_receipts').select('user_id').eq('user_id',a.id);
  if(receipts.error) throw receipts.error;
  if(process.argv.includes('--skip-import')) report('SKIP','Import tests disabled explicitly; no import requests will be sent');
  else if(receipts.data.length) report('SKIP','One-time import tests: User A already has an import receipt; existing receipt preserved');
  else {
    const fixture={id:`live-test-${runId}`,company:marker,title:'Disposable imported role',url:'https://example.com/import',date:'2026-10-30',status:'To Apply'};
    const importId=await cloudImportId(a.id,fixture.id); tracked.add(importId);
    const raw=JSON.stringify([fixture]); let localMutations=0;
    const storage={getItem:()=>raw,setItem:()=>{localMutations++;throw new Error('LOCAL_MUTATION')},removeItem:()=>{localMutations++;throw new Error('LOCAL_MUTATION')}} as unknown as Storage;
    await check('Import rejects mismatched account',async()=>{
      const result=await b.client.rpc('import_local_applications',{source_snapshot:[{...fixture,id:allocate()}],expected_user_id:a.id});
      requireTrue(result.error?.code==='P0001');
    });
    await check('Invalid import rolls back all rows and receipt',async()=>{
      const first=allocate(),second=allocate();
      const result=await a.client.rpc('import_local_applications',{source_snapshot:[{...fixture,id:first},{...fixture,id:second,status:'Invalid'}],expected_user_id:a.id});
      requireTrue(result.error?.code==='23514');
      const rows=await a.client.from('applications').select('id').in('id',[first,second]);
      if(rows.error) throw rows.error; requireTrue(rows.data.length===0);
      const receipt=await a.client.from('local_import_receipts').select('user_id').eq('user_id',a.id);
      if(receipt.error) throw receipt.error; requireTrue(receipt.data.length===0);
    });
    const imported=await check('Local import verifies cloud readback and retains source data',async()=>{
      const result=await migrateLocalApplications(a.id,a.client,storage);
      requireTrue(result.verified && result.count===1 && result.localDataRetained && localMutations===0);
      receiptCreated=true;
    });
    if(imported) {
      await check('Repeated imports create no duplicate rows',async()=>{
        const results=await Promise.all([migrateLocalApplications(a.id,a.client,storage),migrateLocalApplications(a.id,a.client,storage)]);
        requireTrue(results.every(r=>r.verified && r.count===1));
        const rows=await a.client.from('applications').select('id').eq('id',importId);
        if(rows.error) throw rows.error; requireTrue(rows.data.length===1 && localMutations===0);
      });
      await check('User B cannot read User A import receipt',async()=>{
        const result=await b.client.from('local_import_receipts').select('user_id').eq('user_id',a.id);
        if(result.error) throw result.error; requireTrue(result.data.length===0);
      });
      await check('Retry after deletion does not resurrect imported records',async()=>{
        await createCloudApplications(a.client).remove(importId);
        const result=await a.client.rpc('import_local_applications',{source_snapshot:[{...fixture,id:importId}],expected_user_id:a.id});
        if(result.error) throw result.error;
        const rows=await a.client.from('applications').select('id').eq('id',importId);
        if(rows.error) throw rows.error; requireTrue(rows.data.length===0);
      });
    } else report('SKIP','Duplicate and post-delete import tests: initial import failed');
  }
  for(const user of users) await check(`User ${user.label} deletes own application`,async()=>{
    await createCloudApplications(user.client).remove(user.rowId);
    const result=await user.client.from('applications').select('id').eq('id',user.rowId);
    if(result.error) throw result.error; requireTrue(result.data.length===0);
  });
}
try { await main(); }
catch(error) { failed++;report('FAIL',stage,safeCode(error));report('SKIP','Remaining tests blocked by failed setup or preflight'); }
finally {
  // IDs are allocated before requests, including negative tests, to handle uncertain responses.
  // Marker + exact ID prevents touching any pre-existing applications. Try both owners
  // in case an ownership-transfer test unexpectedly succeeded.
  let cleanupOK=true;
  for(const user of users) for(const id of tracked) {
    try {
      const result=await user.client.from('applications').delete().eq('id',id).eq('company',marker);
      if(result.error) throw result.error;
      const verify=await user.client.from('applications').select('id').eq('id',id);
      if(verify.error || verify.data.length) throw new Error('CLEANUP');
    } catch {cleanupOK=false;}
  }
  if(users.length && tracked.size) {report(cleanupOK?'PASS':'FAIL','Cleanup verified for this run’s disposable application IDs');if(!cleanupOK) failed++;}
  if(receiptCreated) report('INFO','User A test import receipt retained: RLS grants no receipt DELETE permission');
  for(const user of users) await check(`User ${user.label} signs out`,async()=>{
    await createAuthService(user.client).signOut();
    const {data}=await user.client.auth.getSession();requireTrue(data.session===null);
  });
  report('INFO','No browser localStorage, dashboard, or real application records were modified by this harness');
  process.exitCode=failed?1:0;
}
