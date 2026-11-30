import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from './client.ts';

export function createAuthService(client: SupabaseClient = getSupabaseClient()) {
  return {
    async signUp(email: string, password: string, emailRedirectTo?: string) {
      const { data, error } = await client.auth.signUp({ email, password, options: { emailRedirectTo } });
      if (error) throw error;
      // A null session means email confirmation is required. Do not treat it as signed in.
      return data;
    },
    async signIn(email: string, password: string) {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw error;
      return data;
    },
    async signOut() {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
    },
    async currentUser() {
      const { data, error } = await client.auth.getUser();
      if (error) throw error;
      if (!data.user) throw new Error('Sign in before accessing cloud applications.');
      return data.user;
    },
    subscribe: (callback: Parameters<typeof client.auth.onAuthStateChange>[0]) => client.auth.onAuthStateChange(callback),
  };
}
