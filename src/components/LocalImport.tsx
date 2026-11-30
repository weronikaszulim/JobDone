import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { migrateLocalApplications, parseLocalSnapshot } from '../integrations/supabase/migrateLocal';

export function LocalImport({client,user,onImported}:{client:SupabaseClient;user:User;onImported:()=>Promise<boolean>}) {
  const [count,setCount]=useState(0),[open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[confirmed,setConfirmed]=useState(false),[completed,setCompleted]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    let active=true;
    (async()=>{
      const local=parseLocalSnapshot(localStorage.getItem('jobdone.applications.v1'));
      if(!local.length) return;
      const {data,error}=await client.from('local_import_receipts').select('user_id').eq('user_id',user.id).maybeSingle();
      if(error) throw error;
      if(active&&!data){setCount(local.length);setOpen(true);}
    })().catch(()=>{if(active)setError('Could not check the local backup for import. It has not been changed. Reload to try again.');});
    return ()=>{active=false;};
  },[client,user.id]);
  useEffect(()=>{if(open)dialog.current?.showModal();},[open]);
  const close=()=>{if(!busy){setOpen(false);setConfirmed(false);setError('');}};
  return <>
    {!open&&error&&<p className="error" role="alert">{error}</p>}
    {!open&&count>0&&!completed&&<div className="import-notice"><span>{count} applications saved on this device.</span><button className="auth-switch" onClick={()=>setOpen(true)}>Review import</button></div>}
    {open&&<dialog ref={dialog} className="form-dialog" aria-labelledby="import-heading" onCancel={e=>{e.preventDefault();close();}}>
      <h2 id="import-heading">Import local applications?</h2>
      <p className="muted">{count} applications are saved in this browser. Import them into <strong>{user.email}</strong>?</p>
      <p className="muted">Existing cloud applications will not be overwritten. The original local data will remain on this device. This is a one-time import for this account.</p>
      <label className="import-confirm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/><span>I confirm these applications belong in this account, including if this is a test account.</span></label>
      {error&&<p className="error" role="alert">{error}</p>}
      <div className="dialog-footer"><button className="secondary-button" disabled={busy} onClick={close}>Not now</button><button className="primary-button" disabled={!confirmed||busy} onClick={async()=>{
        if(!confirmed||busy) return;setBusy(true);setError('');
        try {await migrateLocalApplications(user.id,client);setCompleted(true);setOpen(false);await onImported();}
        catch {setError('Import could not be verified. Your local backup is unchanged. If a previous import already completed or cloud data differs, do not retry with changed data; reconcile it first.');}
        finally {setBusy(false);}
      }}>{busy?'Importing and verifying…':'Import applications'}</button></div>
    </dialog>}
  </>;
}
