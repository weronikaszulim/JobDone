import {admin,env,must,google,tokenParams} from '../_shared/server.ts';
import {crypt,hash,scope,randomState} from '../_shared/security.ts';
Deno.serve(async(req)=>{
 // OAuth callback deliberately accepts no Supabase JWT; one-time state is its authorization.
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Type':'text/plain'};
 try {
  if(req.method!=='GET')return new Response('Method not allowed',{status:405,headers});
  const url=new URL(req.url),state=url.searchParams.get('state'),code=url.searchParams.get('code');
  if(!state||!/^[a-f0-9]{64}$/.test(state))throw new Error('Invalid callback');
  const db=admin();
  const transaction=must(await db.rpc('gmail_consume_oauth',{state_digest:await hash(state)}));
  if(!transaction)throw new Error('Expired transaction');
  if(!code||url.searchParams.has('error'))throw new Error('Consent cancelled');
  const tokens=await google('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...tokenParams(),code,grant_type:'authorization_code',redirect_uri:env('GOOGLE_REDIRECT_URI')})});
  if(!tokens.refresh_token||!tokens.access_token||tokens.scope?.split(' ').some((s:string)=>s!==scope)||!tokens.scope?.split(' ').includes(scope))throw new Error('Unexpected grant');
  const profile=await google('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{Authorization:`Bearer ${tokens.access_token}`}});
  const proof=randomState();
  const staged=must(await db.rpc('gmail_transition',{owner_id:transaction.user_id,operation:'stage',payload:{epoch:transaction.epoch,proof_hash:await hash(proof),email:profile.emailAddress,refresh_cipher:await crypt(tokens.refresh_token,env('GMAIL_TOKEN_KEY'),transaction.user_id)}}));
  if(!staged){
   // Discard credentials from an invalidated attempt. Do not revoke an old
   // token here: Google revocation can also invalidate a newer grant.
   throw new Error('Connection attempt cancelled');
  }
  // Finalization requires BOTH this callback-browser proof and the initiating JobDone identity.
  return new Response(null,{status:303,headers:{...headers,Location:env('APP_ORIGIN')+'/#gmail-finish='+proof}});
 }catch{return new Response('Gmail connection was not completed. Return to JobDone and try again. No application status was changed.',{status:400,headers});}
});
