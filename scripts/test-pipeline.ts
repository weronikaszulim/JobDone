import assert from 'node:assert/strict';
import { applicationMove } from '../src/data/pipeline.ts';
import { pipelineStages, type PipelineEntry } from '../src/data/companies.ts';
import { statuses } from '../src/data/applications.ts';
import { dashboardPatch } from '../src/integrations/supabase/dashboard.ts';
import type { ApplicationRow } from '../src/integrations/supabase/applications.ts';

assert.deepEqual(pipelineStages, ['Researching', 'To Apply', 'Applied', 'Next Steps', 'Rejected']);
const research: PipelineEntry = { kind: 'research', id: 'research:c', companyId: 'c', company: 'Company', title: 'Company research', url: '', date: '2026-11-01', status: 'Researching' };
for (const target of pipelineStages) assert.equal(applicationMove(research, target), null);
for (const source of statuses) for (const target of pipelineStages) {
  const entry: PipelineEntry = { kind: 'application', id: 'a', company: 'Company', title: 'Role', url: 'https://example.invalid', date: '2026-11-01', status: source };
  const snapshot = JSON.stringify(entry);
  const move = applicationMove(entry, target);
  if (target === 'Researching' || target === source) assert.equal(move, null);
  else assert.deepEqual(move, { company: entry.company, title: entry.title, url: entry.url, date: entry.date, status: target });
  assert.equal(JSON.stringify(entry), snapshot);
}
assert.equal(applicationMove(undefined, 'Applied'), null);
assert.equal(applicationMove({ ...research, kind: 'application', status: 'Applied' }, 'made-up-stage'), null);
const original: ApplicationRow = { id:'a', user_id:'u', company:'Company', job_title:'Role', job_url:'', location:'Keep', notes:'Keep', applied_at:'2026-11-01', status:'To Apply', created_at:'2026-11-01T09:32:00Z', updated_at:'2026-11-01T10:00:00Z' };
const entry: PipelineEntry = { kind:'application', id:'a', company:'Company', title:'Role', url:'', date:'2026-11-01', status:'To Apply' };
assert.deepEqual(dashboardPatch(applicationMove(entry, 'Applied')!, original), { company:'Company', job_title:'Role', job_url:'', status:'Applied' });
console.log('PASS: all application-stage moves, research boundary, no-op/invalid/external moves, immutable inputs and preservation of dates/notes/location through existing save mapping.');
