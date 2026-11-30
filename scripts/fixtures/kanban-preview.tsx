// Isolated browser-test fixtures only. No Supabase client, credentials or network writes.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Dashboard } from '../../src/App';
import '../../src/styles.css';
import '../../src/editorial.css';

const owner = { id: 'offline-owner', email: 'offline@example.invalid' };
const date = '2026-11-07T12:00:00Z';
const application = (id: string, company: string, title: string, status: string) => ({ id, user_id: owner.id, company, job_title: title, job_url: '', status, location: 'Preserve location', notes: 'Preserve notes', applied_at: '2026-11-01', created_at: date, updated_at: date });
const data: Record<string, any[]> = {
  applications: [application('app-1', 'Northstar', 'Product Designer', 'To Apply'), application('app-2', 'Fieldwork', 'Frontend Engineer', 'Applied'), application('app-3', 'Common Ground', 'Design Engineer', 'Next Steps'), application('app-4', 'Sunday Studio', 'UX Researcher', 'Rejected')],
  companies: [{ id: 'company-1', user_id: owner.id, name: 'Paper & Form', website: 'https://example.invalid', industry: 'Design & publishing', location: 'Amsterdam', careers_page: 'https://example.invalid/careers', research_notes: 'Independent tools for thoughtful teams.', notes: 'Preserve company notes', created_at: date, updated_at: date }],
  company_research: [{ company_id: 'company-1', user_id: owner.id, created_at: date }],
};
const qa = { data, writes: [] as any[], failNext: false };
(window as any).__qa = qa;
const client: any = {
  auth: { getUser: async () => ({ data: { user: owner }, error: null }), signOut: async () => ({ error: null }) },
  functions: { invoke: async () => { throw new Error('Gmail must not be invoked by this test'); } },
  rpc: async () => { throw new Error('RPC must not be invoked by this test'); },
  from(table: string) {
    const filters: [string, any][] = []; let operation = 'read'; let patch: any; let start = 0; let end = Infinity;
    const query: any = {};
    query.select = () => query;
    query.eq = (key: string, value: any) => { filters.push([key, value]); return query; };
    query.order = () => query;
    query.range = (a: number, b: number) => { start = a; end = b; return query; };
    query.limit = () => query;
    query.update = (value: any) => { operation = 'update'; patch = value; return query; };
    query.insert = (value: any) => { operation = 'insert'; patch = value; return query; };
    query.delete = () => { operation = 'delete'; return query; };
    function execute(single: boolean) {
      if(new URLSearchParams(location.search).has('missing')&&['people','calendar_events'].includes(table))return {data:null,error:{code:'PGRST205'}};
      const rows = data[table] ?? [];
      let matches = rows.filter(row => filters.every(([key, value]) => row[key] === value));
      if (operation !== 'read') {
        qa.writes.push({ table, operation, patch, filters });
        if (qa.failNext) { qa.failNext = false; return { data: null, error: { code: 'NETWORK' } }; }
        if (operation !== 'insert' && matches.length !== 1) return { data: null, error: { code: 'PGRST116' } };
        if (operation === 'update') matches.forEach(row => Object.assign(row, patch, { updated_at: new Date().toISOString() }));
        if (operation === 'delete') data[table] = rows.filter(row => !matches.includes(row));
        if (operation === 'insert') {
          const row = { ...patch, created_at: date, updated_at: date };
          if (rows.some(existing => existing.id === row.id)) return { data: null, error: { code: '23505' } };
          rows.push(row); data[table] = rows; matches = [row];
          if (table === 'companies') data.company_research.push({ company_id: row.id, user_id: row.user_id, created_at: date });
        }
      }
      const result = structuredClone(matches.slice(start, end + 1));
      return { data: single ? result[0] ?? null : result, error: single && !result.length ? { code: 'PGRST116' } : null };
    }
    query.single = async () => execute(true);
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(execute(false)).then(resolve);
    return query;
  },
};
createRoot(document.getElementById('root')!).render(<Dashboard client={client} user={owner as any}/>);
