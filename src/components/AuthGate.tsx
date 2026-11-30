import { useEffect, useState, type ReactNode } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getSupabaseClient } from '../integrations/supabase/client';
import { createAuthService } from '../integrations/supabase/auth';

export function AuthGate({ children }: { children: (client: SupabaseClient, user: User) => ReactNode }) {
  const [client] = useState(() => { try { return getSupabaseClient(); } catch { return null; } });
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!client) return;
    let active = true, eventReceived = false;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      eventReceived = true;
      if(active) { setUser(session?.user ?? null); setLoading(false); setError(''); }
    });
    client.auth.getSession().then(({data,error}) => {
      if(!active || eventReceived) return;
      if(error) setError('Could not restore your session. Please sign in again.');
      setUser(data.session?.user ?? null); setLoading(false);
    }).catch(() => { if(active && !eventReceived) { setError('Could not restore your session. Please sign in again.'); setLoading(false); } });
    return () => { active=false; subscription.unsubscribe(); };
  }, [client]);
  if(!client) return <div className="auth-shell"><section className="auth-panel"><h1>Connect JobDone</h1><p className="muted">Set the Supabase project URL and publishable key in .env.local, then restart the development server.</p></section></div>;
  if(loading) return <div className="auth-shell"><p role="status" className="muted">Opening your workspace…</p></div>;
  if(user) return children(client,user);
  return <AuthForm client={client} initialError={error}/>;
}
function AuthForm({client,initialError}:{client:SupabaseClient;initialError:string}) {
  const [mode,setMode] = useState<'signin'|'signup'>('signin');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(initialError);
  const [message,setMessage] = useState('');
  return <div className="auth-shell"><section className="auth-panel"><a className="brand" href="/">JobDone</a><h1>{mode==='signin'?'Sign in':'Create your account'}</h1><p className="muted">Your applications, saved securely to your account.</p>
    <form onSubmit={async e => {
      e.preventDefault(); if(busy) return;
      const form=e.currentTarget; const data=new FormData(form);
      const email=String(data.get('email')).trim(),password=String(data.get('password'));
      setBusy(true);setError('');setMessage('');
      try {
        const auth=createAuthService(client);
        if(mode==='signin') await auth.signIn(email,password);
        else {
          const result=await auth.signUp(email,password,`${window.location.origin}/`);
          if(!result.session) {setMessage('Check your email to confirm your account. Open the confirmation link in this browser, then sign in.');setMode('signin');}
        }
        const field=form.elements.namedItem('password') as HTMLInputElement | null;
        if(field) field.value='';
      } catch(e) {
        const code=(e as {code?:string})?.code;
        setError(code==='email_not_confirmed'?'Confirm your email before signing in.':code==='weak_password'?'Choose a stronger password with at least 12 characters.':code==='over_email_send_rate_limit'||code==='over_request_rate_limit'?'Too many attempts. Please wait before trying again.':mode==='signin'?'Unable to sign in. Check your email, password and connection.':'Unable to create your account. Check the details and your connection, or try signing in.');
      } finally {setBusy(false);}
    }}>
      <label>Email<input name="email" type="email" autoComplete="email" required autoFocus disabled={busy}/></label>
      <label>Password<input name="password" type="password" autoComplete={mode==='signin'?'current-password':'new-password'} minLength={mode==='signup'?12:undefined} required disabled={busy}/></label>
      {mode==='signup'&&<p className="field-hint">Use at least 12 characters.</p>}
      {error&&<p className="error" role="alert">{error}</p>}{message&&<p className="auth-message" role="status">{message}</p>}
      <button className="primary-button" disabled={busy}>{busy?'Please wait…':mode==='signin'?'Sign in':'Create account'}</button>
    </form><button className="auth-switch" disabled={busy} onClick={()=>{setMode(mode==='signin'?'signup':'signin');setError('');setMessage('');}}>{mode==='signin'?'New to JobDone? Create an account':'Already have an account? Sign in'}</button>
  </section></div>;
}
