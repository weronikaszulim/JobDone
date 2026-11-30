import { useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Company } from '../data/companies';

export function CompaniesView({ companies, ready, failed, onOpen, onNew }: { companies: Company[]; ready: boolean; failed: boolean; onOpen: (company: Company) => void; onNew: () => void }) {
  const [search, setSearch] = useState('');
  const visible = companies.filter(c => `${c.name} ${c.industry} ${c.location}`.toLowerCase().includes(search.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  return <section className="companies-section" aria-label="Companies">
    <p className="muted">Keep company research in one place.</p>
    <div className="toolbar"><div className="search-field"><Search size={16}/><input aria-label="Search companies" placeholder="Search companies…" value={search} onChange={e => setSearch(e.target.value)}/>{search && <button className="icon-button" aria-label="Clear company search" onClick={() => setSearch('')}><X size={14}/></button>}</div></div>
    <div className="table-container"><table className="companies-table"><thead><tr><th>Company</th><th>Industry</th><th>Location</th></tr></thead><tbody>{visible.map(company => <tr key={company.id}><td><button className="company-name" disabled={!ready} onClick={() => onOpen(company)}>{company.name}</button></td><td>{company.industry || '—'}</td><td>{company.location || '—'}</td></tr>)}</tbody></table>
    {!visible.length && <div className="empty-state"><h3>{!ready ? failed ? 'Companies unavailable' : 'Loading companies…' : companies.length ? 'No matching companies' : 'No companies yet'}</h3><p>{!ready ? 'Your existing applications are unchanged.' : companies.length ? 'Try another name, industry or location.' : 'Add a company to begin your research.'}</p>{ready && !companies.length && <button className="primary-button" onClick={onNew}>Add your first company</button>}</div>}</div>
    <div className="table-footer">{visible.length} {visible.length === 1 ? 'company' : 'companies'}</div>
  </section>;
}
