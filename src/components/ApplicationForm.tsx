import type { Company } from '../data/companies';
import { knownEmployer, logoUrl } from '../data/logos';
import { CompanyLogo } from './CompanyLogo';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { statuses, today, type Application, type ApplicationInput } from '../data/applications';
export function ApplicationForm({ application, companies = [], onClose, onSave }: { companies?: Company[]; application: Application | null; onClose: () => void; onSave: (input: ApplicationInput) => Promise<boolean> }) {
  const [url,setUrl]=useState(application?.url||'');
  const [company,setCompany]=useState(application?.company||'');
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!busy)onClose();}} onClick={e => { if(!busy && e.target === dialog.current) onClose(); }} className="form-dialog">
    <div className="dialog-header"><button className="icon-button" aria-label="Close form" disabled={busy} onClick={onClose}><X size={18}/></button></div>
    <h2>{application ? 'Edit application' : 'New application'}</h2><p className="muted">{application ? 'Keep the details up to date.' : 'Add a job link and application details.'}</p>
    <form onSubmit={async e => { e.preventDefault(); if(busy) return; const data = new FormData(e.currentTarget); const company = String(data.get('company')).trim(); const title = String(data.get('title')).trim(); const url = String(data.get('url')).trim(); if(!company || !title) { setError('Please enter a company and position.'); return; } if(url) { try { if(!['http:','https:'].includes(new URL(url).protocol)) throw new Error(); } catch { setError('Enter a valid http:// or https:// job URL.'); return; } } setBusy(true); const ok = await onSave({ company, title, url, date: String(data.get('date')), status: data.get('status') as ApplicationInput['status'] }); setBusy(false); if(ok) onClose(); else setError('Could not save to your account. Check your connection, or cancel and refresh the list before trying again.'); }}>
      <label>Job URL <span className="optional">optional</span><input autoFocus name="url" type="url" placeholder="https://company.com/careers/your-next-role" value={url} onChange={e=>{setUrl(e.target.value);if(!company&&!application){const employer=knownEmployer(e.target.value,companies);if(employer)setCompany(employer.name);}}} /></label>
      <p className="field-hint">Known employer websites can fill the company name. Check the details; job-board links may need manual entry.</p>
      <CompanyLogo name={company} url={logoUrl(company,url,companies)}/><label>Company<input name="company" required maxLength={100} placeholder="e.g. Linear" value={company} onChange={e=>setCompany(e.target.value)}/></label>
      <label>Position<input name="title" required maxLength={150} placeholder="e.g. Product Designer" defaultValue={application?.title}/></label>
      <div className="form-grid"><label>Date added<input name="date" type="date" required defaultValue={application?.date ?? today()}/></label><label>Status<select name="status" defaultValue={application?.status ?? 'To Apply'}>{statuses.map(s => <option key={s}>{s}</option>)}</select></label></div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="dialog-footer"><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : application ? 'Save changes' : 'Add application'}</button></div>
    </form>
  </dialog>;
}
