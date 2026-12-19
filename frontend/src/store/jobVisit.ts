import type { JobFilter } from '@/components/job-center/JobOverview';

export interface JobVisit {
  id: string | null;
  tab: 'profile' | 'match' | 'source';
  report: 'structure' | 'quality' | 'match';
  filter: JobFilter;
  scroll: number;
  overviewScroll: number;
  resumes: Record<string, string>;
}

const key = 'resume-pilot:job-visit';

export function readJobVisit(owner: string): JobVisit | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (saved?.owner === owner && Date.now() - saved.left < 30 * 60_000) return saved.visit;
  } catch { /* Storage is optional. */ }
}

export function saveJobVisit(owner: string, visit: JobVisit) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ owner, visit, left: Date.now() }));
  } catch { /* Private browsing can disable session storage. */ }
}

export function clearJobVisit() {
  try { sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
}
