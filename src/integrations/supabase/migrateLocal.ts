import type { SupabaseClient } from '@supabase/supabase-js';
import { statuses, type Application } from '../../data/applications.ts';
import { createAuthService } from './auth.ts';
import { getSupabaseClient } from './client.ts';
const LOCAL_KEY = 'jobdone.applications.v1';

export function parseLocalSnapshot(raw: string | null): Application[] {
  if (raw === null) return [];
  const input: unknown = JSON.parse(raw);
  if (!Array.isArray(input)) throw new Error('Invalid local applications; nothing was changed.');
  const unique = new Map<string, Application>();
  for (const a of input) {
    if (!a || typeof a.id !== 'string' || !a.id || typeof a.company !== 'string' || !a.company.trim() || a.company.length > 100 || typeof a.title !== 'string' || !a.title.trim() || a.title.length > 150 || typeof a.url !== 'string' || !statuses.includes(a.status) || typeof a.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(a.date) || !Number.isFinite(Date.parse(a.date)) || new Date(a.date).toISOString().slice(0,10) !== a.date) throw new Error('Invalid local application; nothing was changed.');
    if (a.url && !['http:', 'https:'].includes(new URL(a.url).protocol)) throw new Error('Invalid job URL; nothing was changed.');
    const normalized: Application = { id:a.id, company:a.company, title:a.title, url:a.url, date:a.date, status:a.status };
    const previous = unique.get(a.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(normalized)) throw new Error('Conflicting duplicate local IDs; reconcile before importing.');
    unique.set(a.id, normalized);
  }
  return [...unique.values()].sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// Stable, user-scoped UUIDs support old non-UUID local IDs and copied browser data.
export async function cloudImportId(userId: string, localId: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(['jobdone-local-v1', userId, localId]))));
  digest[6] = (digest[6] & 15) | 0x50;
  digest[8] = (digest[8] & 63) | 0x80;
  const hex = [...digest.slice(0,16)].map(n => n.toString(16).padStart(2,'0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

/** Explicitly invoke for the account the user has chosen; never auto-import on login. */
export async function migrateLocalApplications(expectedUserId: string, client: SupabaseClient = getSupabaseClient(), storage: Storage = localStorage) {
  const user = await createAuthService(client).currentUser();
  if (user.id !== expectedUserId) throw new Error('The signed-in account changed. Import cancelled.');
  const raw = storage.getItem(LOCAL_KEY);
  const local = parseLocalSnapshot(raw);
  if (!local.length) return { verified: true, count: 0, localDataRetained: true };
  const snapshot = await Promise.all(local.map(async a => ({ ...a, id: await cloudImportId(user.id,a.id) })));
  const { data: ids, error } = await client.rpc('import_local_applications', { source_snapshot: snapshot, expected_user_id: user.id });
  if (error) throw error;
  if (!Array.isArray(ids) || ids.length !== snapshot.length || new Set(ids).size !== snapshot.length || snapshot.some(a => !ids.includes(a.id))) throw new Error('Import response did not match the local data. Local data retained.');
  // Read the durable receipt back through RLS, independently from the RPC result.
  const { data: receipt, error: receiptError } = await client.from('local_import_receipts').select('source_snapshot,imported_ids').eq('user_id',user.id).single();
  if (receiptError) throw receiptError;
  if (JSON.stringify(parseLocalSnapshot(JSON.stringify(receipt.source_snapshot))) !== JSON.stringify(parseLocalSnapshot(JSON.stringify(snapshot)))) throw new Error('Import receipt verification failed. Local data retained.');
  for (let offset=0; offset<snapshot.length; offset+=100) {
    const chunk = snapshot.slice(offset,offset+100);
    const { data, error: readError } = await client.from('applications').select('id,user_id,company,job_title,job_url,status,created_at').eq('user_id',user.id).in('id',chunk.map(a=>a.id));
    if (readError) throw readError;
    for (const a of chunk) {
      const row = data.find(r=>r.id===a.id);
      if (!row || row.user_id!==user.id || row.company!==a.company || row.job_title!==a.title || row.job_url!==a.url || row.status!==a.status || row.created_at.slice(0,10)!==a.date) throw new Error('Cloud data differs from the original import. No rows were overwritten; local data retained.');
    }
  }
  if ((await createAuthService(client).currentUser()).id !== user.id || storage.getItem(LOCAL_KEY) !== raw) throw new Error('Account or local data changed during verification. Local data retained; reconcile before continuing.');
  // No deletion, even after verification. The server receipt is the authoritative completion marker.
  return { verified:true, count:snapshot.length, localDataRetained:true };
}
