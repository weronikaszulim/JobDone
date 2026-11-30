import { statuses, type Application } from './applications.ts';

export const companyFields = ['name', 'website', 'industry', 'location', 'careers_page', 'research_notes', 'notes'] as const;
export type CompanyInput = Record<typeof companyFields[number], string>;
export interface Company extends CompanyInput { id: string; user_id: string; created_at: string; updated_at: string }
export interface ResearchCard { company_id: string; user_id: string; created_at: string }
export const pipelineStages = ['Researching', ...statuses] as const;
export type PipelineStage = typeof pipelineStages[number];
export type PipelineEntry =
  | (Application & { kind: 'application' })
  | { kind: 'research'; id: string; company: string; companyId: string; title: string; url: string; date: string; status: 'Researching' };

export function companyInput(value: CompanyInput): CompanyInput {
  const result = Object.fromEntries(companyFields.map(field => [field, value[field].trim()])) as CompanyInput;
  if (!result.name || result.name.length > 100) throw new Error('Enter a company name of up to 100 characters.');
  for (const field of ['website', 'careers_page'] as const) {
    if (!result[field]) continue;
    try {
      const url = new URL(result[field]);
      if (!['https:', 'http:'].includes(url.protocol) || !url.hostname || url.username || url.password || /\s/.test(result[field]) || result[field].length > 2048) throw new Error();
    } catch { throw new Error('Use a valid http:// or https:// website or careers page URL without embedded credentials.'); }
  }
  if (result.industry.length > 150 || result.location.length > 200 || result.research_notes.length > 20000 || result.notes.length > 20000) throw new Error('One of the company details is too long.');
  return result;
}

export function pipelineEntries(applications: Application[], companies: Company[], research: ResearchCard[]): PipelineEntry[] {
  const byId = new Map(companies.map(company => [company.id, company]));
  const seen = new Set<string>();
  const cards: PipelineEntry[] = [];
  for (const card of research) {
    const company = byId.get(card.company_id);
    if (!company || company.user_id !== card.user_id || seen.has(card.company_id)) continue;
    seen.add(card.company_id);
    cards.push({ kind: 'research', id: `research:${company.id}`, companyId: company.id, company: company.name, title: 'Company research', url: '', date: card.created_at.slice(0, 10), status: 'Researching' });
  }
  return [...cards, ...applications.map(application => ({ ...application, kind: 'application' as const }))];
}
