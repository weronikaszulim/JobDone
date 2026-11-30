import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eventDay,eventInput,localDate,localInstant,upcoming,personInput } from '../src/data/organizer.ts';
import { employerHost,logoUrl } from '../src/data/logos.ts';
const input={title:'Interview',event_type:'Video interview' as const,event_date:'2026-11-07',all_day:false,start_at:localInstant('2026-11-07','10:30'),end_at:null,location:'',meeting_url:'',notes:'',application_id:null};
assert.equal(eventDay(input),'2026-11-07');
assert.equal(eventInput({...input,all_day:true}).start_at,null);
assert.throws(()=>eventInput({...input,end_at:localInstant('2026-11-07','09:30')}));
assert.throws(()=>eventInput({...input,event_date:'2026-02-30'}));
assert.throws(()=>eventInput({...input,meeting_url:'javascript:alert(1)'}));
assert.throws(()=>personInput({name:'',role:'',company_id:null,company_name:'',email:'',linkedin_url:'',notes:''}));
assert.throws(()=>personInput({name:'Test',role:'',company_id:null,company_name:'',email:'',linkedin_url:'https://linkedin.com.evil.example/a',notes:''}));
const row={...input,id:'test',user_id:'test',created_at:'',updated_at:''};
assert.equal(upcoming([row],new Date('2026-11-08T12:00:00')).length,0);
assert.equal(upcoming([{...row,all_day:true}],new Date('2026-11-07T23:59:00')).length,1);
assert.equal(localDate(new Date('2026-11-07T00:30:00')),'2026-11-07');
for(const host of ['linkedin.com','boards.greenhouse.io','jobs.lever.co','indeed.com','company.myworkdayjobs.com'])assert.equal(employerHost('https://'+host+'/job'),null);
assert.equal(logoUrl('Linear','https://linear.app/careers',[]),'https://linear.app/favicon.ico');
assert.equal(logoUrl('Unknown','https://random-job-board.com/job',[]),null);
assert.equal(employerHost('http://127.0.0.1/'),null);
assert.equal(employerHost('https://user:password@example.com/'),null);
const sql=readFileSync(new URL('../supabase/migrations/202611070001_people_calendar.sql',import.meta.url),'utf8');
for(const table of ['people','calendar_events']){assert.ok(sql.includes(`alter table public.${table} force row level security`));assert.ok(sql.includes(`alter table public.${table} enable row level security`));}
assert.ok(!/alter table public\.(applications|companies)|disable row level security|security definer/i.test(sql));
console.log('PASS organizer validation, local dates, upcoming events, conservative logos, and migration guard checks. Database RLS execution requires JobDone Test.');

if (Intl.DateTimeFormat().resolvedOptions().timeZone==='Europe/Amsterdam') assert.throws(()=>localInstant('2026-03-29','02:30'));
