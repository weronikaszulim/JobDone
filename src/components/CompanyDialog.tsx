import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { companyFields, companyInput, type Company, type CompanyInput } from '../data/companies';

export function CompanyDialog({ company, onClose, onSave }: { company: Company | null; onClose: () => void; onSave: (input: CompanyInput) => Promise<boolean> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  const [editing, setEditing] = useState(!company);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);
  const close = () => { if (!locked.current) onClose(); };
  return <dialog ref={dialog} className="form-dialog company-dialog" onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === dialog.current) close(); }}>
    <div className="dialog-header"><button className="icon-button" aria-label="Close company" disabled={busy} onClick={close}><X size={18}/></button></div>
    <h2>{editing ? company ? 'Edit company' : 'New company' : company?.name}</h2>
    {!editing && company ? <>
      <p className="muted">Company research</p>
      <dl className="company-details">{companyFields.filter(field => field !== 'name').map(field => <div key={field}><dt>{labels[field]}</dt><dd>{company[field] || '—'}</dd></div>)}</dl>
      <div className="dialog-footer"><button className="secondary-button" onClick={close}>Close</button><button className="primary-button" onClick={() => setEditing(true)}>Edit company</button></div>
    </> : <form onSubmit={async e => {
      e.preventDefault(); if (locked.current) return;
      setError('');
      let values: CompanyInput;
      try {
        const data = new FormData(e.currentTarget);
        const editable = Object.fromEntries(companyFields.map(field => [field, String(data.get(field) ?? '')])) as CompanyInput;
        values = companyInput(editable);
        if (company) for (const field of companyFields) {
          // Hidden legacy fields and untouched values are retained verbatim.
          if (field === 'research_notes' || field === 'careers_page' || editable[field] === company[field]) values[field] = company[field];
        }
      }
      catch (e) { setError((e as Error).message); return; }
      locked.current = true; setBusy(true);
      try { if (await onSave(values)) onClose(); else setError('Could not save this company. Close this window and refresh Companies before trying again.'); }
      catch { setError('Could not save this company. Check your connection and try again.'); }
      finally { locked.current = false; setBusy(false); }
    }}>
      <p className="muted">{company ? 'Update your research without adding another pipeline entry.' : 'A Researching entry will be added to your pipeline. No job opening is needed.'}</p>
      <fieldset disabled={busy} className="company-fields">
        <label>Name<input autoFocus name="name" required maxLength={100} defaultValue={company?.name}/></label>
        <label>Website<input type="url" name="website" maxLength={2048} placeholder="https://example.com" defaultValue={company?.website}/></label>
        <div className="form-grid"><label>Industry<input name="industry" maxLength={150} defaultValue={company?.industry}/></label><label>Location<input name="location" maxLength={200} defaultValue={company?.location}/></label></div>
        <label>Notes<textarea name="notes" rows={3} maxLength={20000} defaultValue={company?.notes}/></label>
      </fieldset>
      {company && (company.research_notes || company.careers_page) && <details className="legacy-company-details"><summary>Previously saved company information</summary><p className="field-hint">Retained unchanged when you save. Use Notes above for new updates.</p><dl className="company-details">{company.research_notes && <div><dt>Previous research notes</dt><dd>{company.research_notes}</dd></div>}{company.careers_page && <div><dt>Saved careers page</dt><dd>{company.careers_page}</dd></div>}</dl></details>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-footer"><button type="button" disabled={busy} className="secondary-button" onClick={close}>Cancel</button><button disabled={busy} className="primary-button">{busy ? 'Saving…' : company ? 'Save changes' : 'Add company'}</button></div>
    </form>}
  </dialog>;
}
const labels: Record<string, string> = { website: 'Website', industry: 'Industry', location: 'Location', careers_page: 'Careers page', research_notes: 'Products / research notes', notes: 'Notes' };
