import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function validateConfiguration(url: string | undefined, key: string | undefined) {
  if (!url || !key) throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.');
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error('Invalid Supabase project URL.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Use the HTTPS project URL from Supabase.');
  }
  // Deliberately reject legacy JWT keys as well as secret/service-role keys.
  if (!key.startsWith('sb_publishable_') || key === 'sb_publishable_replace_me') {
    throw new Error('Use a Supabase publishable key (sb_publishable_…), never a secret or service-role key.');
  }
  return { url: parsed.origin, key };
}
let client: SupabaseClient | undefined;
export function getSupabaseClient(): SupabaseClient {
  if (!client) {
    const config = validateConfiguration(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
    client = createClient(config.url, config.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    });
  }
  return client;
}
