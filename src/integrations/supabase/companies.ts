import type { SupabaseClient } from '@supabase/supabase-js';
import { companyFields, companyInput, type Company, type CompanyInput, type ResearchCard } from '../../data/companies.ts';
import { createAuthService } from './auth.ts';

const fields = 'id,user_id,name,website,industry,location,careers_page,research_notes,notes,created_at,updated_at';
export function companyError(error: unknown): string {
  const code = (error as { code?: string })?.code;
  if (code === '42P01' || code === 'PGRST205') return 'Companies is not set up in this database yet. Existing applications are unchanged.';
  if (code === 'PGRST116') return 'This company changed or is unavailable. Close this window and refresh Companies before editing again.';
  if (code === '23505') return 'This company may already be saved. Refresh Companies before trying again.';
  return 'Could not save or load companies. Check your connection and refresh before trying again.';
}
export function createCompanies(client: SupabaseClient, expectedUserId: string) {
  const auth = createAuthService(client);
  async function owner() {
    const user = await auth.currentUser();
    if (user.id !== expectedUserId) throw new Error('Account changed');
    return user.id;
  }
  return {
    async list(): Promise<{ companies: Company[]; research: ResearchCard[] }> {
      const userId = await owner();
      async function pages(table: string, columns: string, idColumn: string) {
        const rows: unknown[] = [];
        for (let offset = 0; ; offset += 500) {
          const { data, error } = await client.from(table).select(columns).eq('user_id', userId).order('created_at', { ascending: false }).order(idColumn).range(offset, offset + 499);
          if (error) throw error;
          rows.push(...data);
          if (data.length < 500) return rows;
        }
      }
      const [companies, research] = await Promise.all([pages('companies', fields, 'id'), pages('company_research', 'company_id,user_id,created_at', 'company_id')]);
      return { companies: companies as Company[], research: research as ResearchCard[] };
    },
    async save(input: CompanyInput, id: string, previous?: Company): Promise<Company> {
      const userId = await owner();
      // Unchanged legacy values are not edited or revalidated by the simplified form.
      const validationInput = { ...input };
      if (previous) for (const field of ['careers_page', 'research_notes'] as const) {
        if (input[field] === previous[field]) validationInput[field] = '';
      }
      const values = companyInput(validationInput);
      if (previous && (previous.user_id !== userId || previous.id !== id)) throw new Error('Company owner mismatch');
      const patch = previous ? Object.fromEntries(companyFields.filter(field => input[field] !== previous[field]).map(field => [field, values[field]])) : values;
      const query = previous
        ? (Object.keys(patch).length ? client.from('companies').update(patch) : client.from('companies').select(fields)).eq('id', id).eq('user_id', userId).eq('updated_at', previous.updated_at)
        : client.from('companies').insert({ ...values, id, user_id: userId });
      const { data, error } = await query.select(fields).single();
      if (error) {
        // A lost response may be retried with the same ID; never overwrite an existing row.
        if (!previous && error.code === '23505') {
          const retry = await client.from('companies').select(fields).eq('id', id).eq('user_id', userId).single();
          if (!retry.error && retry.data && companyFields.every(field => retry.data[field] === values[field])) return retry.data as Company;
        }
        throw error;
      }
      return data as Company;
    },
  };
}
