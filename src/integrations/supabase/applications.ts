import type { SupabaseClient } from '@supabase/supabase-js';
import type { Application, Status } from '../../data/applications.ts';
import { createAuthService } from './auth.ts';
import { getSupabaseClient } from './client.ts';

export interface ApplicationRow {
  id: string; user_id: string; company: string; job_title: string; job_url: string;
  location: string; status: Status; applied_at: string | null; notes: string;
  created_at: string; updated_at: string;
}
export type CloudApplicationInput = Pick<ApplicationRow, 'company' | 'job_title' | 'job_url' | 'location' | 'status' | 'applied_at' | 'notes'> & { created_at?: string };
const fields = 'id,user_id,company,job_title,job_url,location,status,applied_at,notes,created_at,updated_at';
export function toDashboardApplication(row: ApplicationRow): Application {
  return { id: row.id, company: row.company, title: row.job_title, url: row.job_url, date: row.created_at.slice(0, 10), status: row.status };
}
// Explicit row operations avoid deleting other-device changes via a whole-list snapshot save.
export function createCloudApplications(client: SupabaseClient = getSupabaseClient(), expectedUserId?: string) {
  const auth = createAuthService(client);
  async function currentUser() {
    const user = await auth.currentUser();
    if (expectedUserId && user.id !== expectedUserId) throw new Error('Account changed; request cancelled.');
    return user;
  }
  return {
    async list(): Promise<ApplicationRow[]> {
      const user = await currentUser();
      const result: ApplicationRow[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await client.from('applications').select(fields).eq('user_id', user.id).order('created_at', { ascending: false }).order('id').range(offset, offset + 499);
        if (error) throw error;
        result.push(...data as ApplicationRow[]);
        if (data.length < 500) return result;
      }
    },
    async create(input: CloudApplicationInput, id?: string): Promise<ApplicationRow> {
      const user = await currentUser();
      const { data, error } = await client.from('applications').insert({ ...input, ...(id ? { id } : {}), user_id: user.id }).select(fields).single();
      if (error) throw error;
      return data as ApplicationRow;
    },
    async update(id: string, input: Partial<CloudApplicationInput>, expectedUpdatedAt?: string): Promise<ApplicationRow> {
      const user = await currentUser();
      let query = client.from('applications').update(input).eq('id', id).eq('user_id', user.id);
      if (expectedUpdatedAt) query = query.eq('updated_at', expectedUpdatedAt);
      const { data, error } = await query.select(fields).single();
      if (error) throw error;
      return data as ApplicationRow;
    },
    async remove(id: string, expectedUpdatedAt?: string): Promise<void> {
      const user = await currentUser();
      let query = client.from('applications').delete().eq('id', id).eq('user_id', user.id);
      if (expectedUpdatedAt) query = query.eq('updated_at', expectedUpdatedAt);
      const { data, error } = await query.select('id').single();
      if (error) throw error;
      if (!data) throw new Error('Application was not deleted.');
    },
  };
}
