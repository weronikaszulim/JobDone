import { CompanyLogo } from './CompanyLogo';
import { logoUrl } from '../data/logos';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { ExternalLink, GripVertical, Trash2 } from 'lucide-react';
import { statuses, type Application } from '../data/applications';
import { pipelineStages, type Company, type PipelineEntry, type PipelineStage } from '../data/companies';
import { applicationMove } from '../data/pipeline';

type Props = {
  stages?: readonly PipelineStage[];
  entries: PipelineEntry[];
  companies: Company[];
  ready: boolean;
  researchReady: boolean;
  busy: boolean;
  researchBusy: boolean;
  error: string;
  researchError: string;
  onOpen: (entry: PipelineEntry) => void;
  onDelete: (application: Application) => void;
  onMove: (id: string, stage: string) => Promise<boolean>;
};
const stageClass = (stage: string) => stage.toLowerCase().replaceAll(' ', '-');
const dragType = 'application/x-jobdone-application';

export function KanbanBoard(props: Props) {
  const { stages = pipelineStages, entries, companies, ready, researchReady, busy, researchBusy, error, researchError, onOpen, onDelete, onMove } = props;
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<PipelineStage | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const locked = useRef(false);
  const focusAfterMove = useRef<{ id: string; stage: PipelineStage } | null>(null);
  const controls = useRef(new Map<string, HTMLSelectElement>());
  const columns = useRef(new Map<string, HTMLElement>());
  const instructions = useId();
  const headingPrefix = useId();
  const active = entries.find(entry => entry.id === dragId);
  const canDrop = (stage: PipelineStage) => !!applicationMove(active, stage) && ready && !busy && !pending;

  useEffect(() => {
    if (busy || !ready) { setDragId(null); setOver(null); }
  }, [busy, ready]);
  useEffect(() => {
    if (!pending && focusAfterMove.current) {
      const { id, stage } = focusAfterMove.current;
      (controls.current.get(id) ?? columns.current.get(stage))?.focus({ preventScroll: true });
      focusAfterMove.current = null;
    }
  }, [entries, pending]);

  async function move(entry: PipelineEntry, stage: string) {
    if (locked.current || !ready || busy || !applicationMove(entry, stage)) return;
    locked.current = true; setPending(entry.id); setDragId(null); setOver(null);
    setAnnouncement(`Saving ${entry.company}…`);
    try {
      const ok = await onMove(entry.id, stage);
      setAnnouncement(ok ? `${entry.company} moved to ${stage}.` : `Could not confirm the move for ${entry.company}. Check the error above and refresh before retrying.`);
      focusAfterMove.current = { id: entry.id, stage: ok ? stage as PipelineStage : entry.status };
    } catch {
      setAnnouncement(`Could not move ${entry.company}. Please refresh before retrying.`);
      focusAfterMove.current = { id: entry.id, stage: entry.status };
    } finally { locked.current = false; setPending(null); }
  }
  function startDrag(event: DragEvent<HTMLElement>, entry: PipelineEntry) {
    if (entry.kind !== 'application' || !ready || busy || locked.current || (event.target instanceof Element && event.target.closest('select, a, input, [data-no-drag]'))) {
      event.preventDefault(); return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(dragType, entry.id);
    setDragId(entry.id);
  }

  return <>
    <p className="board-instructions" id={instructions}>Drag applications between stages, or use the status menu on each card.</p>
    <div className={`kanban-board ${stages.length === 1 ? 'single-stage-board' : ''}`} role="region" aria-label={stages.length === 1 ? `${stages[0]} pipeline board` : 'Pipeline board, scroll horizontally for all five stages'} aria-describedby={instructions} tabIndex={0}>
      {stages.map(stage => {
        const research = stage === 'Researching';
        const loaded = research ? researchReady : ready;
        const failure = research ? researchError : error;
        const cards = entries.filter(entry => entry.status === stage);
        return <section key={stage} className={`kanban-column stage-${stageClass(stage)} ${over === stage && canDrop(stage) ? 'drop-target' : ''}`} aria-labelledby={`${headingPrefix}-${stageClass(stage)}`} aria-busy={!loaded && !failure} tabIndex={-1} ref={node => { if (node) columns.current.set(stage, node); else columns.current.delete(stage); }}
          onDragOver={event => { if (canDrop(stage)) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setOver(stage); } }}
          onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(null); }}
          onDrop={event => {
            event.preventDefault(); setOver(null);
            if (active && canDrop(stage) && event.dataTransfer.getData(dragType) === active.id) void move(active, stage);
            else setDragId(null);
          }}>
          <div className="column-heading"><h2 id={`${headingPrefix}-${stageClass(stage)}`}>{stage}</h2><span className="column-count" aria-label={`${cards.length} visible entries`}>{loaded ? cards.length : '—'}</span></div>
          <div className="column-cards">
            {cards.map(entry => {
              const isResearch = entry.kind === 'research';
              const company = isResearch ? companies.find(company => company.id === entry.companyId) : undefined;
              const disabled = isResearch ? !researchReady || researchBusy : !ready || busy || !!pending;
              return <article key={entry.id} className={`pipeline-card ${isResearch ? 'research-card' : ''} ${dragId === entry.id ? 'is-dragging' : ''}`} draggable={!isResearch && !disabled} aria-busy={pending === entry.id} onDragStart={event => startDrag(event, entry)} onDragEnd={() => { setDragId(null); setOver(null); }}>
                <button className="card-open" disabled={disabled} onClick={() => onOpen(entry)} aria-label={isResearch ? `View ${entry.company} company research` : `Edit ${entry.title} at ${entry.company}`}>
                  <span className="card-eyebrow">{isResearch ? 'Company' : 'Application'}{!isResearch && <GripVertical size={14} aria-hidden="true"/>}</span>
                  <span className="card-company"><CompanyLogo name={entry.company} url={logoUrl(entry.company,entry.url,companies,company?.website)}/>{entry.company}</span>
                  <span className="card-role">{isResearch ? company?.industry || 'Explore this company' : entry.title}</span>
                  {company?.location && <span className="card-location">{company.location}</span>}
                  <span className="card-date">Added {new Date(`${entry.date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                </button>
                <div className="card-footer">
                  {isResearch ? <span className="research-label">Company research</span> : <>
                    <select aria-label={`Status for ${entry.title} at ${entry.company}`} value={entry.status} disabled={disabled} onChange={event => void move(entry, event.target.value)} ref={node => { if (node) controls.current.set(entry.id, node); else controls.current.delete(entry.id); }}>
                      {statuses.map(status => <option key={status}>{status}</option>)}
                    </select>
                    {entry.url && <a className="icon-button" href={entry.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${entry.company} job posting`}><ExternalLink size={14}/></a>}
                    <button className="icon-button card-delete" data-no-drag disabled={disabled} aria-label={`Delete ${entry.title} at ${entry.company}`} onClick={() => onDelete(entry)}><Trash2 size={14}/></button>
                  </>}
                </div>
                {pending === entry.id && <span className="card-saving">Saving…</span>}
              </article>;
            })}
            {!cards.length && <p className="column-empty">{failure ? 'Unavailable. Use Refresh above.' : !loaded ? 'Loading…' : 'No matching entries'}</p>}
          </div>
        </section>;
      })}
    </div>
    <p className="board-feedback" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
  </>;
}
