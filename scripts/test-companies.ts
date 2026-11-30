import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { companyInput, pipelineEntries, pipelineStages, type Company } from '../src/data/companies.ts';
import { statuses } from '../src/data/applications.ts';
import { companyError, createCompanies } from '../src/integrations/supabase/companies.ts';

const input = { name: ' Example ', website: 'https://example.com', industry: 'Software', location: '', careers_page: '', research_notes: 'Research', notes: 'Notes' };
const normalized = companyInput(input);
assert.equal(normalized.name, 'Example');
assert.throws(() => companyInput({ ...input, name: '  ' }));
for (const website of ['javascript:alert(1)', 'https://user:password@example.com', 'not-a-url', 'https://example.com/a b']) assert.throws(() => companyInput({ ...input, website }));
assert.throws(() => companyInput({ ...input, research_notes: 'a'.repeat(20001) }));
assert.deepEqual(statuses, ['To Apply', 'Applied', 'Next Steps', 'Rejected']);
assert.deepEqual(pipelineStages, ['Researching', ...statuses]);
const company: Company = { ...normalized, id: 'company-a', user_id: 'A', created_at: '2026-11-06T12:00:00Z', updated_at: 'v1' };
const research = { company_id: company.id, user_id: 'A', created_at: company.created_at };
const apps = statuses.map((status, i) => ({ id: `application-${i}`, company: 'Existing company', title: 'Existing role', status, url: '', date: '2026-10-30' }));
const before = JSON.stringify(apps);
const entries = pipelineEntries(apps, [company], [research, research, { ...research, company_id: 'missing' }, { ...research, user_id: 'B' }]);
assert.equal(entries.length, 5);
assert.equal(entries[0].status, 'Researching');
assert.equal(entries[0].kind, 'research');
assert.equal(entries[0].url, '');
assert.equal(JSON.stringify(apps), before);
assert.equal(pipelineEntries(apps, [{ ...company, name: 'Renamed' }], [research])[0].company, 'Renamed');
assert.ok(!companyError({ message: 'SECRET', code: 'other' }).includes('SECRET'));
assert.match(companyError({ code: 'PGRST205' }), /not set up/);

type Call = { table: string; method: string; args: unknown[] };
const calls: Call[] = [];
let userId = 'A', writeError: unknown = null, saved = company;
const fake = {
  auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) },
  from(table: string) {
    let writing = false;
    const query: any = {};
    for (const method of ['select', 'eq', 'order', 'range', 'insert', 'update']) query[method] = (...args: unknown[]) => {
      calls.push({ table, method, args });
      if (method === 'insert' || method === 'update') writing = true;
      return query;
    };
    query.single = async () => ({ data: saved, error: writing ? writeError : null });
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: table === 'companies' ? [company] : [research], error: null }).then(resolve);
    return query;
  },
} as unknown as SupabaseClient;
const repo = createCompanies(fake, 'A');
const listed = await repo.list();
assert.equal(listed.research.length, 1);
for (const table of ['companies', 'company_research']) assert.ok(calls.some(c => c.table === table && c.method === 'eq' && c.args[0] === 'user_id' && c.args[1] === 'A'));
calls.length = 0;
await repo.save(input, company.id);
const inserted = calls.find(c => c.method === 'insert')!.args[0] as Record<string, string>;
assert.equal(inserted.id, company.id); assert.equal(inserted.user_id, 'A');
assert.ok(calls.every(c => c.table === 'companies')); // no client-side second insert
calls.length = 0;
await repo.save(input, company.id, company);
assert.ok(calls.some(c => c.method === 'eq' && c.args[0] === 'updated_at' && c.args[1] === 'v1'));
assert.ok(!calls.some(c => c.method === 'insert'));
calls.length = 0;
const legacy = { ...company, careers_page:'https://old.example/path', research_notes:'  Original research\n', notes:'Original general notes' };
await repo.save({ ...legacy, name:'Renamed' }, legacy.id, legacy);
assert.deepEqual(calls.find(c=>c.method==='update')!.args[0], {name:'Renamed'});
calls.length = 0;
await repo.save(legacy, legacy.id, legacy);
assert.ok(!calls.some(c=>c.method==='update' || c.method==='insert'));
assert.ok(calls.some(c=>c.method==='eq' && c.args[0]==='updated_at'));
writeError = { code: '23505' };
assert.equal((await repo.save(input, company.id)).id, company.id); // lost-response retry
saved = { ...company, notes: 'Newer edit' };
await assert.rejects(repo.save(input, company.id)); // never replace a newer edit
writeError = { code: 'PGRST116' };
await assert.rejects(repo.save(input, company.id, company));
userId = 'B'; calls.length = 0;
await assert.rejects(repo.list()); await assert.rejects(repo.save(input, company.id));
assert.equal(calls.length, 0);
userId = 'A';
await assert.rejects(repo.save(input, company.id, { ...company, user_id: 'B' }));

const sql = readFileSync(new URL('../supabase/migrations/202611060001_companies_research.sql', import.meta.url), 'utf8');
assert.match(sql, /company_id uuid primary key/);
assert.match(sql, /after insert on public.companies/);
assert.match(sql, /foreign key \(company_id, user_id\)/);
assert.equal((sql.match(/force row level security/g) ?? []).length, 2);
assert.doesNotMatch(sql, /(?:alter|drop|update|delete from|insert into)\s+(?:table\s+)?public\.(?:applications|gmail_\w+|local_import_receipts)\b/i);
assert.doesNotMatch(sql, /grant\s+(?:all|insert|update|delete)\s+on public.company_research to authenticated/i);
console.log('PASS: company validation, vacancy-free pipeline composition, unchanged application statuses/data, scoped reads/writes, account guards, safe errors, optimistic edits and non-overwriting retries.');
console.log('PASS: migration structure checks. Actual trigger concurrency, RLS and rollback tests still require JobDone Test; no network requests were made.');
