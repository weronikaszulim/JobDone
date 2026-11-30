import {createClient} from 'npm:@supabase/supabase-js@2.118.0';
import {admin,env,must,google,tokenParams} from '../_shared/server.ts';
import {crypt,hash,randomState,scope} from '../_shared/security.ts';
import {detect} from '../_shared/detection.ts';
function plain(part:any):string {
 if(part.mimeType==='text/plain'&&part.body?.data){try{return new TextDecoder().decode(Uint8Array.from(atob(part.body.data.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))).slice(0,20000);}catch{return '';}}
 return (part.parts??[]).map(plain).join('\n').slice(0,20000);
}
Deno.serve(async(req)=>{
 const headers={'Access-Control-Allow-Origin':env('APP_ORIGIN'),'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Vary':'Origin'};
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 if(req.headers.get('origin')&&req.headers.get('origin')!==env('APP_ORIGIN'))return reply({error:'Origin not allowed'},403);
 try{
  const authorization=req.headers.get('Authorization')??'';
  const db=admin();const {data:auth,error}=await db.auth.getUser(authorization.replace(/^Bearer /,''));
  if(error||!auth.user)return reply({error:'Sign in required'},401);
  const userId=auth.user.id;
  const userDb=createClient(env('SUPABASE_URL'),env('SUPABASE_ANON_KEY'),{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {action,proof}=await req.json();
  const transition=async(operation:string,payload:Record<string,unknown>={})=>must(await db.rpc('gmail_transition',{owner_id:userId,operation,payload}));
  if(action==='finish'){
   if(typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof))throw new Error('Invalid proof');
   if(!await transition('finish',{proof_hash:await hash(proof)}))throw new Error('Expired or cancelled connection');
   return reply({connected:true});
  }
  if(action==='status')return reply(await transition('status'));
  if(action==='connect'){
   const state=randomState();
   if(!await transition('begin',{state_hash:await hash(state)}))return reply({error:'Disconnect the existing Gmail connection first.'},409);
   const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
   url.search=new URLSearchParams({client_id:env('GOOGLE_CLIENT_ID'),redirect_uri:env('GOOGLE_REDIRECT_URI'),response_type:'code',scope,access_type:'offline',prompt:'consent select_account',state}).toString();
   return reply({url:url.toString()});
  }
  if(action==='disconnect'){
   const disconnect=await transition('disconnect_begin');
   if(!disconnect)throw new Error('Disconnect unavailable');
   try {
   if(disconnect.refresh_cipher){
    const refresh=await crypt(disconnect.refresh_cipher,env('GMAIL_TOKEN_KEY'),userId,true);
    const revoked=await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:refresh}),signal:AbortSignal.timeout(15000)});
    if(!revoked.ok){const result=await revoked.json().catch(()=>({}));if(revoked.status!==400||result.error!=='invalid_token')throw new Error('Revocation failed');}
   }
   } catch {
    await transition('disconnect_failed',{epoch:disconnect.epoch});
    throw new Error('Revocation failed');
   }
   if(!await transition('disconnect_finish',{epoch:disconnect.epoch}))throw new Error('Connection changed');
   return reply({disconnected:true});
  }
  if(action!=='sync')return reply({error:'Unknown action'},400);
  const connection=await transition('connection');
  if(!connection)return reply({error:'Connect Gmail first, or finish disconnecting.'},409);
  const refreshed=await google('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...tokenParams(),grant_type:'refresh_token',refresh_token:await crypt(connection.refresh_cipher,env('GMAIL_TOKEN_KEY'),userId,true)})});
  if(!refreshed.access_token)throw new Error('Refresh failed');
  const bearer={Authorization:`Bearer ${refreshed.access_token}`};
  // Bounded manual scan; no attachments, entire mailbox storage, or external AI processing.
  const listing=await google('https://gmail.googleapis.com/gmail/v1/users/me/messages?'+new URLSearchParams({q:'newer_than:30d -in:sent -in:drafts {application interview applying candidature rejection}',maxResults:'50'}),{headers:bearer});
  const apps=[];
  for(let start=0;;start+=500){const rows=must(await userDb.from('applications').select('id,company,job_title,status,updated_at,created_at').order('id').range(start,start+499));if(!rows)throw new Error('Application read failed');apps.push(...rows);if(rows.length<500)break;}
  let proposed=0,skipped=0;
  for(const entry of listing.messages??[]){
   const seen=must(await userDb.from('gmail_proposals').select('id').eq('message_id',entry.id).maybeSingle());if(seen){skipped++;continue;}
   const message=await google(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(entry.id)}?format=full`,{headers:bearer});
   const subject=message.payload?.headers?.find((h:any)=>h.name.toLowerCase()==='subject')?.value??'';
   const result=detect(subject+'\n'+plain(message.payload??{}),new Date(Number(message.internalDate)).toISOString(),apps);
   if(!result){skipped++;continue;}
   const a=result.application;
   const proposal=await transition('proposal',{epoch:connection.generation,message_id:entry.id,application_id:a.id,company:a.company,job_title:a.job_title,previous_status:a.status,proposed_status:result.status,expected_updated_at:a.updated_at,reason:result.reason});
   if(!proposal)throw new Error('Connection changed');
   if(proposal.inserted)proposed++;else skipped++;
  }
  must(await db.from('gmail_audit').insert({user_id:userId,event:'synced',details:{proposed,skipped,limited:!!listing.nextPageToken}}));
  return reply({proposed,skipped,limited:!!listing.nextPageToken});
 }catch{return reply({error:'Gmail request could not be completed. Check setup or reconnect if authorization expired. No status changes were applied by sync.'},400);}
});
