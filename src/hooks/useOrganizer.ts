import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OwnedRecord } from '../data/organizer';

// All reads and writes use the signed-in owner, RLS, and optimistic version checks.
export function useOrganizer<T extends OwnedRecord, I extends object>(client: SupabaseClient, userId: string, table: 'people' | 'calendar_events', validate: (input:I)=>I) {
  const [rows,setRows]=useState<T[]>([]), [ready,setReady]=useState(false), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const mounted=useRef(false), locked=useRef(false), generation=useRef(0);
  const message=(e:unknown)=> ['42P01','PGRST205'].includes((e as {code?:string})?.code || '') ? `${table === 'people' ? 'People' : 'Calendar'} needs its database migration. Nothing has been saved. Ask to validate the prepared migration in JobDone Test first.` : 'Could not complete this request. Check your connection; close any open editor and refresh before retrying. Your record may have changed elsewhere.';
  const owner=useCallback(async()=>{const {data,error}=await client.auth.getUser(); if(error || data.user?.id !== userId) throw new Error('Account changed');},[client,userId]);
  const refresh=useCallback(async()=>{
    if(locked.current)return; const request=++generation.current;setReady(false);setError('');
    try {await owner(); const all:T[]=[]; for(let offset=0;;offset+=500){ const {data,error}=await client.from(table).select('*').eq('user_id',userId).order('created_at',{ascending:false}).order('id').range(offset,offset+499);if(error)throw error;all.push(...data as T[]);if(data.length<500)break; } if(mounted.current&&request===generation.current){setRows(all);setReady(true);} }
    catch(e){if(mounted.current&&request===generation.current)setError(message(e));}
  },[client,userId,table,owner]);
  useEffect(()=>{mounted.current=true;void refresh();return()=>{mounted.current=false;generation.current++;};},[refresh]);
  async function mutate(operation:()=>Promise<void>){if(!ready||locked.current)return false;locked.current=true;setBusy(true);setError('');generation.current++;try{await owner();await operation();return mounted.current;}catch(e){if(mounted.current)setError(message(e));return false;}finally{locked.current=false;if(mounted.current)setBusy(false);}}
  async function save(input:I,id:string,previous?:T){return mutate(async()=>{if(previous&&(previous.id!==id||previous.user_id!==userId))throw new Error('Owner mismatch'); const values=validate(input);const query=previous?client.from(table).update(values).eq('id',id).eq('user_id',userId).eq('updated_at',previous.updated_at):client.from(table).insert({...values,id,user_id:userId});const {data,error}=await query.select('*').single();if(error)throw error;if(mounted.current)setRows(rows=>[data as T,...rows.filter(r=>r.id!==id)]);});}
  async function remove(previous:T){return mutate(async()=>{if(previous.user_id!==userId)throw new Error('Owner mismatch');const {error}=await client.from(table).delete().eq('id',previous.id).eq('user_id',userId).eq('updated_at',previous.updated_at).select('id').single();if(error)throw error;if(mounted.current)setRows(rows=>rows.filter(r=>r.id!==previous.id));});}
  return {rows,ready,busy,error,refresh,save,remove};
}
