import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ApplicationInput } from '../data/applications';
import { createCloudApplications, toDashboardApplication, type ApplicationRow } from '../integrations/supabase/applications';
import { cloudError, dashboardPatch } from '../integrations/supabase/dashboard';

export function useApplications(client: SupabaseClient, userId: string) {
  const repository = useMemo(() => createCloudApplications(client, userId), [client, userId]);
  const [rows, setRows] = useState<ApplicationRow[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  const locked = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    if (locked.current) return false;
    const request = ++generation.current;
    setReady(false); setError('');
    try {
      const data = await repository.list();
      if (mounted.current && generation.current === request) { setRows(data); setReady(true); }
      return true;
    } catch (e) { if (mounted.current && generation.current === request) setError(cloudError(e)); return false; }
  }, [repository]);
  useEffect(() => { mounted.current = true; void refresh(); return () => { mounted.current = false; generation.current++; }; }, [refresh]);
  async function mutate(operation: () => Promise<void>) {
    if (!ready || locked.current) return false;
    locked.current = true; setBusy(true); setError(''); generation.current++;
    try { await operation(); return mounted.current; }
    catch(e) { if(mounted.current) setError(cloudError(e)); return false; }
    finally { locked.current = false; if(mounted.current) setBusy(false); }
  }
  async function save(input: ApplicationInput, id: string, editing: boolean) {
    return mutate(async () => {
      const previous = rows.find(row => row.id === id);
      if (editing && !previous) throw new Error('Missing application');
      const patch = dashboardPatch(input, previous);
      const row = editing
        ? await repository.update(id, patch, previous!.updated_at)
        : await repository.create({ ...patch, location:'', notes:'', applied_at:null }, id);
      if (mounted.current) setRows(current => [row, ...current.filter(a => a.id !== row.id)]);
    });
  }
  async function remove(id: string) {
    return mutate(async () => {
      const previous = rows.find(row => row.id === id);
      if (!previous) throw new Error('Missing application');
      await repository.remove(id, previous.updated_at);
      if (mounted.current) setRows(current => current.filter(row => row.id !== id));
    });
  }
  return { rows, applications:rows.map(toDashboardApplication), ready, busy, error, refresh, save, remove };
}
