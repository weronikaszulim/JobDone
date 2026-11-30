import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Company, CompanyInput, ResearchCard } from '../data/companies';
import { companyError, createCompanies } from '../integrations/supabase/companies';

export function useCompanies(client: SupabaseClient, userId: string) {
  const repository = useMemo(() => createCompanies(client, userId), [client, userId]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [research, setResearch] = useState<ResearchCard[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false), locked = useRef(false), generation = useRef(0);
  const refresh = useCallback(async () => {
    if (locked.current) return;
    const request = ++generation.current;
    setReady(false); setError('');
    try {
      const result = await repository.list();
      if (mounted.current && request === generation.current) { setCompanies(result.companies); setResearch(result.research); setReady(true); }
    } catch (e) { if (mounted.current && request === generation.current) setError(companyError(e)); }
  }, [repository]);
  useEffect(() => { mounted.current = true; void refresh(); return () => { mounted.current = false; generation.current++; }; }, [refresh]);
  async function save(input: CompanyInput, id: string, previous?: Company) {
    if (!ready || locked.current) return false;
    locked.current = true; setBusy(true); setError(''); generation.current++;
    try {
      const company = await repository.save(input, id, previous);
      if (!mounted.current) return false;
      setCompanies(rows => [company, ...rows.filter(row => row.id !== id)]);
      // The insert trigger commits before the company response. Match its stable identity.
      if (!previous) setResearch(rows => rows.some(row => row.company_id === id) ? rows : [...rows, { company_id: id, user_id: userId, created_at: company.created_at }]);
      return true;
    } catch (e) { if (mounted.current) setError(companyError(e)); return false; }
    finally { locked.current = false; if (mounted.current) setBusy(false); }
  }
  return { companies, research, ready, busy, error, refresh, save };
}
