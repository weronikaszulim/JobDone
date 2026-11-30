import { statuses, type ApplicationInput, type Status } from './applications.ts';
import type { PipelineEntry } from './companies.ts';

// Both drag/drop and the keyboard status control use this boundary.
// Research records never enter the application save path.
export function applicationMove(entry: PipelineEntry | undefined, target: string): ApplicationInput | null {
  if (!entry || entry.kind !== 'application' || !statuses.includes(target as Status) || entry.status === target) return null;
  return { company: entry.company, title: entry.title, url: entry.url, date: entry.date, status: target as Status };
}
