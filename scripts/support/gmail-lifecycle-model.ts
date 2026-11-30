// Deterministic test double for the database RPC contract, not a PostgreSQL emulator.
// Real locking/transaction guarantees must be tested in JobDone Test after approval.
export function lifecycleModel(tables:Record<string,any[]>,clock=()=>Date.now()){
 const rows=(name:string)=>tables[name]??(tables[name]=[]);
 const remove=(name:string,predicate:(r:any)=>boolean)=>{const found=rows(name).filter(predicate);tables[name]=rows(name).filter(r=>!predicate(r));return found;};
 function transition(owner:string,operation:string,p:any={}){
  let l=rows('gmail_lifecycle').find(r=>r.user_id===owner);
  if(!l){l={user_id:owner,epoch:crypto.randomUUID(),phase:'disconnected',deadline:null};rows('gmail_lifecycle').push(l);}
  const now=clock();
  for(const t of ['gmail_oauth_states','gmail_pending_connections'])remove(t,r=>r.user_id===owner&&Date.parse(r.expires_at)<=now);
  if(l.phase==='authorizing'&&l.deadline<=now)Object.assign(l,{phase:'disconnected',epoch:crypto.randomUUID(),deadline:null});
  const c=rows('gmail_connections').find(r=>r.user_id===owner);
  if(operation==='cleanup')return {ok:true};
  if(operation==='status')return {connected:!!c,email:c?.email??null};
  if(operation==='connection')return l.phase==='connected'&&c?.generation===l.epoch?c:null;
  if(operation==='begin'){
   if(c||['connected','disconnecting'].includes(l.phase))return null;
   for(const t of ['gmail_oauth_states','gmail_pending_connections'])remove(t,r=>r.user_id===owner);
   Object.assign(l,{phase:'authorizing',epoch:crypto.randomUUID(),deadline:now+600000});
   rows('gmail_oauth_states').push({user_id:owner,state_hash:p.state_hash,epoch:l.epoch,expires_at:new Date(l.deadline).toISOString()});return {ok:true};
  }
  if(operation==='stage'){
   if(l.phase!=='authorizing'||l.epoch!==p.epoch||rows('gmail_pending_connections').some(r=>r.user_id===owner&&r.epoch===l.epoch))return null;
   rows('gmail_pending_connections').push({...p,user_id:owner,expires_at:new Date(Math.min(l.deadline,now+300000)).toISOString()});return {ok:true};
  }
  if(operation==='finish'){
   if(l.phase!=='authorizing')return null;
   const pending=remove('gmail_pending_connections',r=>r.user_id===owner&&r.proof_hash===p.proof_hash&&r.epoch===l.epoch)[0];
   if(!pending)return null;
   rows('gmail_connections').push({user_id:owner,email:pending.email,refresh_cipher:pending.refresh_cipher,generation:l.epoch});l.phase='connected';l.deadline=null;
   rows('gmail_audit').push({user_id:owner,event:'connected'});return {ok:true};
  }
  if(operation==='disconnect_begin'){
   if(l.phase==='disconnecting'&&l.deadline>now)return null;
   Object.assign(l,{phase:'disconnecting',epoch:crypto.randomUUID(),deadline:now+60000});
   for(const t of ['gmail_oauth_states','gmail_pending_connections'])remove(t,r=>r.user_id===owner);
   return {epoch:l.epoch,refresh_cipher:c?.refresh_cipher??null};
  }
  if(operation==='disconnect_failed'){
   if(l.phase==='disconnecting'&&l.epoch===p.epoch)l.deadline=now;return null;
  }
  if(operation==='disconnect_finish'){
   if(l.epoch!==p.epoch)return null;
   if(l.phase==='disconnected')return {ok:true};
   if(l.phase!=='disconnecting')return null;
   remove('gmail_connections',r=>r.user_id===owner);l.phase='disconnected';l.deadline=null;rows('gmail_audit').push({user_id:owner,event:'disconnected'});return {ok:true};
  }
  if(operation==='proposal'){
   if(l.phase!=='connected'||l.epoch!==p.epoch)return null;
   if(!rows('applications').some(r=>r.id===p.application_id&&r.user_id===owner))return null;
   if(rows('gmail_proposals').some(r=>r.user_id===owner&&r.message_id===p.message_id))return {inserted:false};
   rows('gmail_proposals').push({...p,user_id:owner});return {inserted:true};
  }
  throw new Error('Unknown model operation');
 }
 return {transition,consume(digest:string){
  const s=rows('gmail_oauth_states').find(r=>r.state_hash===digest);if(!s)return null;
  transition(s.user_id,'cleanup');
  const l=rows('gmail_lifecycle').find(r=>r.user_id===s.user_id);
  const removed=remove('gmail_oauth_states',r=>r.state_hash===digest)[0];
  return removed&&l.phase==='authorizing'&&s.epoch===l.epoch?{user_id:s.user_id,epoch:s.epoch}:null;
 },async rpc(name:string,args:any){
  try{return {data:name==='gmail_consume_oauth'?this.consume(args.state_digest):transition(args.owner_id,args.operation,args.payload),error:null};}
  catch{return {data:null,error:{code:'MODEL_FAILURE'}};}
 }};
}
