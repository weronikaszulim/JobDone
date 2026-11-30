import {lifecycleModel} from './support/gmail-lifecycle-model.ts';
// Exercises the actual handler source with in-memory database and Google doubles.
// No environment files, real credentials, network requests or database writes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {crypt,hash,randomState,scope} from '../supabase/functions/_shared/security.ts';
import {detect} from '../supabase/functions/_shared/detection.ts';
type Row=Record<string,any>;
const tables:Record<string,Row[]>={};
let identity:string|null='user-a', googleCalls=0, revokeStatus=200, revokeCalls=0;
let revokeHook:(()=>Promise<void>)|undefined;
const key=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
const config:Record<string,string>={APP_ORIGIN:'http://localhost:5173',GOOGLE_CLIENT_ID:'fixture-client',GOOGLE_CLIENT_SECRET:'fixture-secret',GOOGLE_REDIRECT_URI:'https://example.invalid/callback',GMAIL_TOKEN_KEY:key,SUPABASE_URL:'https://example.invalid',SUPABASE_ANON_KEY:'fixture-key'};
let googleReply:(url:string)=>unknown=()=>{throw new Error('Unexpected Google request');};
const model=lifecycleModel(tables);
const db={rpc:model.rpc.bind(model),auth:{getUser:async()=>({data:{user:identity?{id:identity}:null},error:null})},from(name:string){
 let operation='select',inserted:Row|null=null;const filters:((r:Row)=>boolean)[]=[];
 const execute=(single=false)=>{
  const rows=tables[name]??=[];let matched=rows.filter(r=>filters.every(f=>f(r)));
  if(operation==='insert'){rows.push(inserted!);matched=[inserted!];}
  if(operation==='delete')tables[name]=rows.filter(r=>!matched.includes(r));
  return {data:single?(matched[0]??null):matched,error:null};
 };
 const query:any={select:()=>query,eq:(k:string,v:unknown)=>{filters.push(r=>r[k]===v);return query;},gt:(k:string,v:string)=>{filters.push(r=>r[k]>v);return query;},delete:()=>{operation='delete';return query;},insert:(r:Row)=>{operation='insert';inserted=r;return query;},order:()=>query,range:()=>query,maybeSingle:async()=>execute(true),single:async()=>{const r=execute(true);return r.data?r:{data:null,error:'not found'};},then:(resolve:any,reject:any)=>Promise.resolve(execute()).then(resolve,reject)};
 return query;
}};
function handler(name:string){
 let result!:(req:Request)=>Promise<Response>;
 const source=readFileSync(new URL(`../supabase/functions/${name}/index.ts`,import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
 const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 const dependencies={Deno:{serve:(fn:typeof result)=>{result=fn;}},createClient:()=>db,admin:()=>db,env:(n:string)=>{if(!(n in config))throw new Error('Missing fixture configuration');return config[n];},must:(r:any)=>{if(r.error)throw new Error('Database failure');return r.data;},google:async(url:string)=>{googleCalls++;return googleReply(url);},tokenParams:()=>({client_id:'fixture',client_secret:'fixture'}),crypt,hash,randomState,scope,detect,fetch:async()=>{revokeCalls++;await revokeHook?.();return new Response(revokeStatus===200?'':JSON.stringify({error:'server_error'}),{status:revokeStatus});}};
 new Function(...Object.keys(dependencies),code)(...Object.values(dependencies));return result;
}
const gmail=handler('gmail'),callback=handler('gmail-callback');
const call=(action:string,extra:Row={},origin='http://localhost:5173')=>gmail(new Request('https://example.invalid/gmail',{method:'POST',headers:{Origin:origin,Authorization:'Bearer fixture','Content-Type':'application/json'},body:JSON.stringify({action,...extra})}));
const cb=(state:string,params='code=fixture')=>callback(new Request(`https://example.invalid/callback?state=${state}&${params}`));
const seed=async(expired=false)=>{const state=randomState();const epoch=crypto.randomUUID();tables.gmail_lifecycle=[{user_id:'user-a',phase:'authorizing',epoch,deadline:Date.now()+(expired?-1000:600000)}];tables.gmail_oauth_states=[{state_hash:await hash(state),user_id:'user-a',epoch,expires_at:new Date(Date.now()+(expired?-1000:600000)).toISOString()}];return state;};
identity=null;assert.equal((await call('connect')).status,401);assert.equal(googleCalls,0);
identity='user-a';assert.equal((await call('connect',{},'https://untrusted.invalid')).status,403);
assert.equal((await callback(new Request('https://example.invalid/callback'))).status,400);
assert.equal((await cb(await seed(true))).status,400);assert.equal(googleCalls,0);
const denied=await seed();assert.equal((await cb(denied,'error=access_denied')).status,400);assert.equal(tables.gmail_oauth_states.length,0);assert.equal(googleCalls,0);
googleReply=()=>({access_token:'fixture-access',refresh_token:'fixture-refresh',scope:scope+' https://mail.google.com/'});
assert.equal((await cb(await seed())).status,400);assert.equal(tables.gmail_pending_connections?.length??0,0);
googleReply=url=>url.includes('/token')?{access_token:'fixture-access',refresh_token:'fixture-refresh',scope}:{emailAddress:'fixture@example.invalid'};
const state=await seed();const response=await cb(state);assert.equal(response.status,303);
assert.equal(response.headers.get('cache-control'),'no-store');
const proof=new URL(response.headers.get('location')!).hash.replace('#gmail-finish=','');
assert.match(proof,/^[a-f0-9]{64}$/);assert.equal(tables.gmail_connections?.length??0,0);
assert.notEqual(tables.gmail_pending_connections[0].refresh_cipher,'fixture-refresh');
const calls=googleCalls;assert.equal((await cb(state)).status,400);assert.equal(googleCalls,calls);
identity='user-b';assert.equal((await call('finish',{proof})).status,400);assert.equal(tables.gmail_pending_connections.length,1);
identity='user-a';assert.equal((await call('finish',{proof})).status,200);assert.equal(tables.gmail_pending_connections.length,0);
assert.equal((await call('finish',{proof})).status,400);assert.equal(tables.gmail_connections.length,1);
assert.equal((await call('connect')).status,409);
const status=await (await call('status')).json();assert.deepEqual(Object.keys(status).sort(),['connected','email']);
revokeStatus=503;assert.equal((await call('disconnect')).status,400);assert.equal(tables.gmail_connections.length,1);
revokeStatus=200;assert.equal((await call('disconnect')).status,200);assert.equal(tables.gmail_connections.length,0);
assert.equal((await call('sync')).status,409);
const connected=await (await call('connect')).json();const consent=new URL(connected.url);assert.equal(consent.origin,'https://accounts.google.com');assert.equal(consent.searchParams.get('scope'),scope);assert.equal(consent.searchParams.get('access_type'),'offline');
assert.notEqual(tables.gmail_oauth_states[0].state_hash,consent.searchParams.get('state'));
tables.gmail_connections=[{user_id:'user-a',generation:'fixture-generation',email:'fixture@example.invalid',refresh_cipher:await crypt('fixture-refresh',key,'user-a')}];
tables.gmail_lifecycle=[{user_id:'user-a',phase:'connected',epoch:'fixture-generation',deadline:null}];
tables.applications=[{id:'app-a',user_id:'user-a',company:'Acme Labs',job_title:'Product Designer',status:'To Apply',created_at:'2026-01-01',updated_at:'2026-01-01'}];
const before=JSON.stringify(tables.applications);
googleReply=url=>url.includes('/token')?{access_token:'fixture-access'}:url.includes('/messages?')?{messages:[{id:'message-a'}]}:{internalDate:String(Date.parse('2026-02-01')),payload:{mimeType:'text/plain',headers:[{name:'Subject',value:'Acme Labs Product Designer'}],body:{data:Buffer.from('Thank you for applying').toString('base64url')}}};
assert.equal((await (await call('sync')).json()).proposed,1);
assert.equal(JSON.stringify(tables.applications),before);
assert.equal(tables.gmail_proposals.length,1);
assert.equal((await (await call('sync')).json()).proposed,0);
assert.equal(tables.gmail_proposals.length,1);
googleReply=()=>{throw new Error('fixture-sensitive-provider-error');};
const failedSync=await call('sync');assert.equal(failedSync.status,400);assert.ok(!(await failedSync.text()).includes('fixture-sensitive-provider-error'));
assert.equal(JSON.stringify(tables.applications),before);
console.log('PASS: sync proposes without updating applications, repeated messages are skipped, provider failure is redacted.');
console.log('PASS: handler authentication, origin rejection, missing/expired/denied state, scope restriction, callback replay, encrypted staging, cross-user proof rejection, proof replay, token-free status response, disconnect failure retention and success, read-only consent.');
console.log('Mocked handler tests only: no real Google, Supabase gateway or database calls.');

// Pause a callback AFTER state consumption and BEFORE tokens return; disconnect wins.
tables.gmail_connections=[];tables.gmail_pending_connections=[];
let release!:()=>void;let started!:()=>void;
const entered=new Promise<void>(resolve=>{started=resolve;});
const gate=new Promise<void>(resolve=>{release=resolve;});
googleReply=async url=>{if(url.includes('/token')){started();await gate;return {access_token:'fixture-access',refresh_token:'fixture-refresh',scope};}return {emailAddress:'fixture@example.invalid'};};
const racing=cb(await seed());await entered;
assert.equal((await call('disconnect')).status,200);release();
assert.equal((await racing).status,400);
assert.equal(tables.gmail_connections.length,0);assert.equal(tables.gmail_pending_connections.length,0);
// RPC rejection during finalization must be a safe error, never successful connection.
assert.equal((await call('finish',{proof:randomState()})).status,400);
console.log('PASS: actual callback handler cannot stage tokens after concurrent disconnect; invalidated finalization fails closed.');

// Two concurrent disconnect requests must never send two revocations in parallel.
tables.gmail_connections=[{user_id:'user-a',generation:'live-version',email:'fixture@example.invalid',refresh_cipher:await crypt('fixture-refresh',key,'user-a')}];
tables.gmail_lifecycle=[{user_id:'user-a',phase:'connected',epoch:'live-version',deadline:null}];
let releaseRevoke!:()=>void,enteredRevoke!:()=>void;
const revoking=new Promise<void>(resolve=>{enteredRevoke=resolve;});
const revokeGate=new Promise<void>(resolve=>{releaseRevoke=resolve;});
revokeHook=async()=>{enteredRevoke();await revokeGate;};
const previousRevokes=revokeCalls;
const firstDisconnect=call('disconnect');await revoking;
assert.equal((await call('disconnect')).status,400);
assert.equal((await call('connect')).status,409);
assert.equal((await call('sync')).status,409);
assert.equal(revokeCalls,previousRevokes+1);releaseRevoke();
assert.equal((await firstDisconnect).status,200);revokeHook=undefined;
googleReply=url=>url.includes('/token')?{access_token:'fixture-access',refresh_token:'fixture-refresh',scope}:{emailAddress:'fixture@example.invalid'};
for(const finishFirst of [true,false]){
 const prepared=await cb(await seed());assert.equal(prepared.status,303);
 const p=new URL(prepared.headers.get('location')!).hash.replace('#gmail-finish=','');
 const outcomes=await Promise.all(finishFirst?[call('finish',{proof:p}),call('disconnect')]:[call('disconnect'),call('finish',{proof:p})]);
 assert.equal(outcomes[finishFirst?1:0].status,200);
 assert.equal(tables.gmail_connections.length,0);assert.equal(tables.gmail_pending_connections.length,0);
}
console.log('PASS: concurrent disconnect sends one revocation; connect/sync blocked during revocation; both finalization/disconnect orderings leave no connection.');
