export type OwnedRecord = { id: string; user_id: string; created_at: string; updated_at: string };
export type PersonInput = { name: string; role: string; company_id: string | null; company_name: string; email: string; linkedin_url: string; notes: string };
export type Person = OwnedRecord & PersonInput;
export const eventTypes = ['Phone interview', 'Video interview', 'In-person interview', 'Assignment', 'Deadline', 'Follow-up', 'Other'] as const;
export type EventInput = { title: string; event_type: typeof eventTypes[number]; event_date: string; all_day: boolean; start_at: string | null; end_at: string | null; location: string; meeting_url: string; notes: string; application_id: string | null };
export type CalendarEvent = OwnedRecord & EventInput;
export function localDate(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; }
export function localTime(value: string | null) { if (!value) return ''; const d = new Date(value); return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; }
export function eventDay(event: EventInput) { return event.all_day ? event.event_date : localDate(new Date(event.start_at!)); }
export function upcoming(events: CalendarEvent[], now = new Date()) { return events.filter(e => e.all_day ? e.event_date >= localDate(now) : new Date(e.end_at || e.start_at!).getTime() >= now.getTime()).sort((a,b) => eventDay(a).localeCompare(eventDay(b)) || (a.start_at || '').localeCompare(b.start_at || '')); }
export function localInstant(day: string, time: string) {
  const d = new Date(`${day}T${time}:00`);
  if (!time || !Number.isFinite(d.getTime()) || localDate(d) !== day || localTime(d.toISOString()) !== time) throw new Error('Choose a valid local date and time. This time may fall in a daylight-saving clock change.');
  return d.toISOString();
}
function text(value: unknown, max: number, required = false) { const result = String(value ?? '').trim(); if (result.length > max || (required && !result)) throw new Error(`Check required fields and text lengths (maximum ${max} characters).`); return result; }
function url(value: unknown, linkedIn = false) { const result = text(value,2048); if (result) { let parsed: URL; try { parsed = new URL(result); } catch { throw new Error('Enter a complete https:// or http:// URL.'); } if (!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password || (linkedIn && !(parsed.hostname === 'linkedin.com' || parsed.hostname.endsWith('.linkedin.com')))) throw new Error('Enter a valid website URL' + (linkedIn ? ' on linkedin.com.' : '.')); } return result; }
export function personInput(input: PersonInput): PersonInput {
  const email = text(input.email,254); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
  return {name:text(input.name,150,true),role:text(input.role,150),company_id:input.company_id || null,company_name:text(input.company_name,150),email,linkedin_url:url(input.linkedin_url,true),notes:text(input.notes,20000)};
}
export function eventInput(input: EventInput): EventInput {
  if (!eventTypes.includes(input.event_type)) throw new Error('Select an event type.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.event_date) || localDate(new Date(`${input.event_date}T12:00:00`)) !== input.event_date) throw new Error('Choose a valid date.');
  if (!input.all_day && (!input.start_at || !Number.isFinite(Date.parse(input.start_at)))) throw new Error('A timed event needs a start time.');
  if (!input.all_day && input.end_at && (!Number.isFinite(Date.parse(input.end_at)) || Date.parse(input.end_at) <= Date.parse(input.start_at!))) throw new Error('End time must be after start time.');
  return {title:text(input.title,200,true),event_type:input.event_type,event_date:input.event_date,all_day:input.all_day,start_at:input.all_day?null:input.start_at,end_at:input.all_day?null:input.end_at,location:text(input.location,500),meeting_url:url(input.meeting_url),notes:text(input.notes,20000),application_id:input.application_id || null};
}
