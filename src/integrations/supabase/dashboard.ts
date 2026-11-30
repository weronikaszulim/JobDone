import type { ApplicationInput } from '../../data/applications.ts';
import type { ApplicationRow } from './applications.ts';

// Preserve columns absent from the existing form, including location, notes and applied_at.
export function dashboardPatch(input: ApplicationInput, previous?: ApplicationRow) {
  return {
    company: input.company, job_title: input.title, job_url: input.url, status: input.status,
    ...(!previous || previous.created_at.slice(0,10) !== input.date ? { created_at: `${input.date}T12:00:00.000Z` } : {}),
  };
}
export function cloudError(error: unknown) {
  const code = (error as {code?: string})?.code;
  if (code === 'PGRST116') return 'This application changed or was removed. Refresh the list before trying again.';
  if (code === '23505') return 'This application may already have been saved. Refresh the list before adding it again.';
  if (code === '42501') return 'Your session cannot access this application. Please sign out and sign in again.';
  return 'Could not complete the cloud request. Check your connection and try again. Your local data is unchanged.';
}
