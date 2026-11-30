import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
export const env=(name:string)=>{const v=Deno.env.get(name);if(!v)throw new Error('Missing server configuration');return v;};
export const admin=()=>createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
export const must=<T>(result:{data:T;error:unknown}):T=>{if(result.error)throw new Error('Database request failed');return result.data;};
export async function google(url:string,init?:RequestInit){
 const response=await fetch(url,{...init,signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error('Google request failed');
 return response.status===204?{}:await response.json();
}
export const tokenParams=()=>({client_id:env('GOOGLE_CLIENT_ID'),client_secret:env('GOOGLE_CLIENT_SECRET')});
