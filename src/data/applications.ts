export const statuses = ['To Apply', 'Applied', 'Next Steps', 'Rejected'] as const;
export type Status = typeof statuses[number];
export interface Application { id: string; company: string; title: string; url: string; date: string; status: Status; }
export type ApplicationInput = Omit<Application, 'id'>;
export interface ApplicationRepository { list(): Promise<Application[]>; save(applications: Application[]): Promise<void>; }
const KEY = 'jobdone.applications.v1';
export const localApplicationRepository: ApplicationRepository = {
  async list() {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data) || !data.every(a => a && typeof a.id === 'string' && typeof a.company === 'string' && typeof a.title === 'string' && typeof a.url === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.date) && statuses.includes(a.status))) throw new Error('Your saved applications could not be read. Existing data has been preserved.');
    return data as Application[];
  },
  async save(applications) { localStorage.setItem(KEY, JSON.stringify(applications)); },
};
export function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
