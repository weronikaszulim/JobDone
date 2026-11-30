// Test-project-only preview. Never fall back to the real dashboard's .env.local.
import { createServer } from 'vite';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
try { process.loadEnvFile('.env.crm-test.local'); }
catch { throw new Error('Create .env.crm-test.local with the two VITE_SUPABASE settings for JobDone Test.'); }
const config = parseEnv(readFileSync('.env.crm-test.local', 'utf8'));
const url = config.VITE_SUPABASE_URL;
const key = config.VITE_SUPABASE_PUBLISHABLE_KEY;
const expected = config.CRM_TEST_EXPECTED_PROJECT_REF;
const original = parseEnv(readFileSync('.env.local', 'utf8'));
if (!/^[a-z0-9]{20}$/.test(expected || '') || url !== `https://${expected}.supabase.co` || new URL(original.VITE_SUPABASE_URL).origin === url || !key?.startsWith('sb_publishable_')) {
  throw new Error('Preview stopped: configure the confirmed JobDone Test URL and its publishable key. No values are logged.');
}
const server = await createServer({
  envDir: false,
  define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url), 'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(key) },
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
});
await server.listen();
console.log('JobDone Test preview: http://127.0.0.1:5174/');
