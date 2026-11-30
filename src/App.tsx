import { AccountAvatar } from './components/AccountAvatar';
import { Home, Building2, Users, Columns3, CalendarDays } from 'lucide-react';
import { HomeView } from './components/HomeView';
import { CalendarView, PeopleView } from './components/Organizer';
import { useOrganizer } from './hooks/useOrganizer';
import { personInput, eventInput, type Person, type PersonInput, type CalendarEvent, type EventInput } from './data/organizer';
import { KanbanBoard } from './components/KanbanBoard';
import { applicationMove } from './data/pipeline';
import { CompaniesView } from './components/CompaniesView';
import { CompanyDialog } from './components/CompanyDialog';
import { useCompanies } from './hooks/useCompanies';
import { pipelineEntries, pipelineStages, type Company, type PipelineStage } from './data/companies';
import { GmailPanel } from './components/GmailPanel';
import { useMemo, useState } from 'react';
import { Check, ExternalLink, MoreHorizontal, Plus, Search, X, Pencil, Trash2 } from 'lucide-react';
import { ApplicationForm } from './components/ApplicationForm';
import { type Application } from './data/applications';
import { useApplications } from './hooks/useApplications';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { AuthGate } from './components/AuthGate';
import { LocalImport } from './components/LocalImport';
import { createAuthService } from './integrations/supabase/auth';
const statusClass = (s: PipelineStage) => s.toLowerCase().replaceAll(' ', '-');
export default function App() {
  return <AuthGate>{(client,user)=><Dashboard key={user.id} client={client} user={user}/>}</AuthGate>;
}
export function Dashboard({client,user}:{client:SupabaseClient;user:User}) {
  const { rows: applicationRows, applications, ready, busy, error, refresh, save, remove } = useApplications(client,user.id);
  const crm = useCompanies(client, user.id);
  const people = useOrganizer<Person, PersonInput>(client,user.id,'people',personInput);
  const events = useOrganizer<CalendarEvent, EventInput>(client,user.id,'calendar_events',eventInput);
  const [companyModal, setCompanyModal] = useState<Company | 'new' | null>(null);
  const companyId = useRef('');
  const newCompany = () => { companyId.current = crypto.randomUUID(); setCompanyModal('new'); };
  const entries = useMemo(() => pipelineEntries(applications, crm.companies, crm.research), [applications, crm.companies, crm.research]);
  const [calendarSelection,setCalendarSelection]=useState<CalendarEvent|null>(null);
  const [signingOut,setSigningOut]=useState(false);
  const [signOutError,setSignOutError]=useState('');
  const newId=useRef('');
  const startNew=()=>{newId.current=crypto.randomUUID();setModal('new');};
  async function signOut() {
    setSigningOut(true);setSignOutError('');
    try {await createAuthService(client).signOut();}
    catch {setSignOutError('Could not sign out. Check your connection and try again.');setSigningOut(false);}
  }
  const [view, setView] = useState<PipelineStage | 'All pipeline' | 'Companies' | 'Home' | 'People' | 'Calendar'>('Home');
  const [layout, setLayout] = useState<'board' | 'list'>('board');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All statuses');
  const [sort, setSort] = useState('newest');
  const [modal, setModal] = useState<Application | 'new' | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Application | null>(null);
  const [notice, setNotice] = useState('');
  const counts = Object.fromEntries(pipelineStages.map(s => [s, entries.filter(a => a.status === s).length]));
  const visible = useMemo(() => entries.filter(a => (view === 'All pipeline' || a.status === view) && (filter === 'All statuses' || a.status === filter) && `${a.company} ${a.title}`.toLowerCase().includes(search.toLowerCase())).sort((a,b) => sort === 'company' ? a.company.localeCompare(b.company) : (sort === 'newest' ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date))), [entries, view, search, filter, sort]);
  const researching = view === 'Researching' || filter === 'Researching';
  const pipelineReady = researching ? crm.ready : ready;
  const pipelineError = researching ? crm.error : error;
  async function moveApplication(id: string, target: string) {
    if (!ready || busy || signingOut) return false;
    const input = applicationMove(entries.find(entry => entry.id === id), target);
    if (!input) return false;
    return save(input, id, true);
  }
  function navigate(next: typeof view) { setCalendarSelection(null); setView(next); setLayout(pipelineStages.includes(next as PipelineStage) ? 'list' : 'board'); setFilter('All statuses'); setSearch(''); }
  return <div className="app-shell">
    <aside className="sidebar"><a className="brand" href="#" onClick={e => { e.preventDefault(); navigate('All pipeline'); }}>JobDone</a>
      <div className="workspace">Personal workspace</div>
      <nav aria-label="Workspace navigation">{([
        {label:'Home',key:'Home',Icon:Home}, {label:'Companies',key:'Companies',Icon:Building2,caption:'Leads'}, {label:'People',key:'People',Icon:Users}, {label:'Applications',key:'All pipeline',Icon:Columns3,caption:'Pipeline'}, {label:'Calendar',key:'Calendar',Icon:CalendarDays},
      ] as const).map(item=><div key={item.key}>{'caption' in item&&<div className="nav-caption">{item.caption}</div>}<button className={`nav-item ${view===item.key || item.key==='All pipeline'&&pipelineStages.includes(view as PipelineStage)?'active':''}`} aria-current={view===item.key?'page':undefined} onClick={()=>navigate(item.key)}><item.Icon size={18} strokeWidth={1.7} aria-hidden="true"/>{item.label}</button></div>)}</nav>
      <AccountAvatar userId={user.id} busy={busy||crm.busy||people.busy||events.busy||signingOut} signingOut={signingOut} onSignOut={signOut}/>
    </aside>
    <div className="main-shell"><main><div className={`page-heading ${view === 'Companies' ? 'companies-heading' : ''}`}><div><p className="page-eyebrow">Personal workspace</p><h1>{['Companies','Home','People','Calendar'].includes(view) ? view : 'Applications'}</h1><p className="page-description">{view === 'Home' ? 'A little clarity for your next chapter.' : view === 'People' ? 'Good conversations start with keeping in touch.' : view === 'Calendar' ? 'Make space for what comes next.' : view === 'Companies' ? 'Make room for the places you want to work.' : 'Company research and applications, in one place.'}</p></div>{['Home','People','Calendar'].includes(view) ? null : view === 'Companies' || view === 'Researching' ? <button className="primary-button" disabled={!crm.ready||crm.busy||signingOut} onClick={newCompany}><Plus size={14}/>New company</button> : <button className="primary-button" disabled={!ready||busy||crm.busy||people.busy||events.busy||signingOut} onClick={startNew}><Plus size={14}/>New application</button>}</div>
      {signOutError&&<div className="error-banner" role="alert">{signOutError}</div>}
      {crm.error && <div className="error-banner" role="alert">{crm.error} <button className="auth-switch" disabled={crm.busy} onClick={() => { setCompanyModal(null); void crm.refresh(); }}>Refresh Companies</button></div>}
      {view === 'Home' ? <HomeView applications={applications} rows={applicationRows} ready={ready} error={error} researchCount={crm.research.length} researchReady={crm.ready} events={events} onApplication={setModal} onEvent={event=>{navigate('Calendar');setCalendarSelection(event);}} onCalendar={()=>navigate('Calendar')} onApplications={()=>navigate('All pipeline')} onCompanies={()=>navigate('Companies')}/> : view === 'People' ? <PeopleView store={people} companies={crm.companies}/> : view === 'Calendar' ? <CalendarView store={events} applications={applications} initialEvent={calendarSelection}/> : view === 'Companies' ? <CompaniesView companies={crm.companies} ready={crm.ready} failed={!!crm.error} onOpen={setCompanyModal} onNew={newCompany}/> : <>
      {error && <div className="error-banner" role="alert">{error} <button className="auth-switch" disabled={busy} onClick={()=>{setModal(null);setDeleting(null);void refresh();}}>Refresh applications</button></div>}
      {ready&&<LocalImport client={client} user={user} onImported={refresh}/>}
      <section className="application-summary" aria-label="Pipeline summary"><button className={`summary-item ${view === 'All pipeline' ? 'selected' : ''}`} aria-pressed={view === 'All pipeline'} onClick={()=>navigate('All pipeline')}>All Pipeline</button>{pipelineStages.map(s => <button aria-pressed={view === s} className={`summary-item ${view === s ? 'selected' : ''}`} onClick={() => navigate(view === s ? 'All pipeline' : s)} key={s}><strong>{counts[s]}</strong> {s}</button>)}</section>
      <section className="applications-section" aria-label={view}>
      <div className="toolbar"><div className="search-field"><Search size={16}/><input aria-label="Search pipeline" placeholder="Search company or position…" value={search} onChange={e => setSearch(e.target.value)}/>{search && <button className="icon-button" aria-label="Clear search" onClick={() => setSearch('')}><X size={14}/></button>}</div><div className="toolbar-controls"><div className="view-toggle" role="group" aria-label="Pipeline view"><button aria-pressed={layout === 'board'} onClick={() => setLayout('board')}>Board</button><button aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>List</button></div><label className="select-control"><select aria-label="Filter by status" value={pipelineStages.includes(view as PipelineStage) ? view : filter} onChange={e => navigate(e.target.value === 'All statuses' ? 'All pipeline' : e.target.value as PipelineStage)}><option>All statuses</option>{pipelineStages.map(s => <option key={s}>{s}</option>)}</select></label><label className="select-control"><select aria-label="Sort applications" value={sort} onChange={e => setSort(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="company">Company A–Z</option></select></label></div></div>
      {layout === 'board' ? <KanbanBoard stages={pipelineStages.includes(view as PipelineStage) ? [view as PipelineStage] : pipelineStages} entries={visible} companies={crm.companies} ready={ready} researchReady={crm.ready} busy={busy||signingOut} researchBusy={crm.busy||signingOut} error={error} researchError={crm.error} onMove={moveApplication} onDelete={setDeleting} onOpen={entry => { if (entry.kind === 'research') { const company = crm.companies.find(company => company.id === entry.companyId); if (company) setCompanyModal(company); } else setModal(entry); }}/> : <>
      <div className="table-container"><table><thead><tr><th>Company</th><th>Position</th><th>Date added</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{visible.map(a => <tr key={a.id}><td><div className="company-cell"><button className="company-name" disabled={a.kind === 'research' ? !crm.ready||crm.busy||signingOut : !ready||busy||signingOut} onClick={() => { if (a.kind === 'research') { const company = crm.companies.find(c => c.id === a.companyId); if (company) setCompanyModal(company); } else setModal(a); }}>{a.company}</button></div></td><td><div className="position-cell"><span>{a.title}</span>{a.url && <a href={a.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${a.company} job posting`}><ExternalLink size={13}/></a>}</div></td><td className="date-cell">{new Date(`${a.date}T12:00:00`).toLocaleDateString('en-GB', {day:'numeric',month:'short',year:'numeric'})}</td><td><span className={`status-badge ${statusClass(a.status)}`}><span/>{a.status}</span></td><td className="action-cell">{a.kind === 'research' ? <button className="auth-switch" disabled={!crm.ready||crm.busy||signingOut} onClick={() => { const company = crm.companies.find(c => c.id === a.companyId); if (company) setCompanyModal(company); }}>View</button> : <><button className="icon-button" aria-label={`Actions for ${a.company}`} disabled={!ready||busy||signingOut} aria-expanded={menu === a.id} onClick={() => setMenu(menu === a.id ? null : a.id)}><MoreHorizontal size={18}/></button>{menu === a.id && <><button className="menu-dismiss" aria-label="Close actions" onClick={() => setMenu(null)}/><div className="row-menu"><button onClick={() => { setModal(a); setMenu(null); }}><Pencil size={14}/>Edit application</button><button className="delete-action" onClick={() => { setDeleting(a); setMenu(null); }}><Trash2 size={14}/>Delete application</button></div></>}</>}</td></tr>)}</tbody></table>
      {visible.length === 0 && <div className="empty-state"><h3>{!pipelineReady ? pipelineError ? 'Unable to load entries' : 'Loading entries…' : researching ? 'No matching research entries' : entries.length ? 'No matching opportunities' : 'No pipeline entries yet'}</h3><p>{!pipelineReady ? 'Refresh after the cloud request completes.' : researching ? 'Add a company to begin researching, or adjust your search.' : entries.length ? 'Try another search or adjust your filters.' : 'Add a company to research or a job to apply for.'}</p>{researching ? <button disabled={!crm.ready||crm.busy||signingOut} className="primary-button" onClick={newCompany}>Add company</button> : entries.length ? <button className="secondary-button" onClick={() => navigate('All pipeline')}>Clear filters</button> : <button disabled={!ready||busy||signingOut} className="primary-button" onClick={startNew}><Plus size={16}/>Add your first application</button>}</div>}
      </div><div className="table-footer"><span>{visible.length} {visible.length === 1 ? 'entry' : 'entries'}{entries.length !== visible.length ? ` of ${entries.length}` : ''}</span></div></>}
      </section>
      <GmailPanel client={client} onChanged={refresh}/>
      </>}
      </main></div>
    {companyModal && <CompanyDialog company={companyModal === 'new' ? null : companyModal} onClose={() => setCompanyModal(null)} onSave={async input => { const ok = await crm.save(input, companyModal === 'new' ? companyId.current : companyModal.id, companyModal === 'new' ? undefined : companyModal); if (ok) setNotice(companyModal === 'new' ? 'Company added to Researching' : 'Company updated'); return ok; }}/>}
    {modal && <ApplicationForm companies={crm.companies} application={modal === 'new' ? null : modal} onClose={() => setModal(null)} onSave={async input => { const ok = await save(input, modal === 'new' ? newId.current : modal.id, modal !== 'new'); if(ok) setNotice(modal === 'new' ? 'Application added' : 'Application updated'); return ok; }}/ >}
    {deleting && <DeleteDialog application={deleting} error={error} onClose={() => setDeleting(null)} onDelete={async () => { const ok = await remove(deleting.id); if(ok) { setDeleting(null); setNotice('Application deleted'); } }}/ >}
    {notice && <div className="toast" role="status"><Check size={15}/>{notice}<button aria-label="Dismiss notification" onClick={() => setNotice('')}><X size={14}/></button></div>}
  </div>;
}
import { useEffect, useRef } from 'react';
function DeleteDialog({application, error, onClose, onDelete}: {application: Application; error:string; onClose: () => void; onDelete: () => Promise<void>}) {
  const ref = useRef<HTMLDialogElement>(null); const [busy,setBusy] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="form-dialog delete-dialog" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}><h2>Delete application?</h2><p className="muted">{application.title} at {application.company} will be permanently removed.</p>{error&&<p className="error" role="alert">{error}</p>}<div className="dialog-footer"><button autoFocus className="secondary-button" disabled={busy} onClick={onClose}>Keep application</button><button className="danger-button" disabled={busy} onClick={async () => { setBusy(true); await onDelete(); setBusy(false); }}>Delete application</button></div></dialog>;
}
