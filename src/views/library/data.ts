// Shelf data: every live note (with body, so spine thickness and pagination need no extra fetch).
import { supabase } from '@/lib/supabase';
import { getNote, type LibraryNote, type NoteKind } from '@/lib/library';

const COLS = 'id,slug,title,body,kind,tags,context,visibility,source,pinned,archived_at,created_at,updated_at,updated_by,version';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadShelfNotes(): Promise<LibraryNote[]> {
  const out: LibraryNote[] = [];
  // Page through in 500s so a big library is never cut off by the API row cap.
  for (let from = 0; from < 20000; from += 500) {
    const res = await supabase.from('notes').select(COLS).is('archived_at', null).order('title').range(from, from + 499);
    if (res.error) throw new Error(`load library: ${res.error.message}`);
    out.push(...(res.data as LibraryNote[]));
    if (res.data.length < 500) break;
  }
  return out;
}

/** ?note= accepts an id or a slug. Looks in the loaded shelf first, then asks the database (archived notes too). */
export async function resolveNote(ref: string, shelf: LibraryNote[]): Promise<LibraryNote | null> {
  const hit = shelf.find((n) => n.id === ref || n.slug === ref);
  if (hit) return hit;
  try {
    if (UUID.test(ref)) return await getNote(ref);
    const res = await supabase.from('notes').select(COLS).eq('slug', ref.toLowerCase()).maybeSingle();
    return (res.data as LibraryNote | null) ?? null;
  } catch {
    return null;
  }
}

export const SHELF_LABEL: Record<NoteKind, string> = {
  fiction: 'Fiction', note: 'Notes', doc: 'Docs', reference: 'References', skill: 'Skills', log: 'Logs',
};

/** Spine text: skills are titled "name: description"; the spine shows the name. */
export function spineTitle(n: Pick<LibraryNote, 'title' | 'kind'>) {
  if (n.kind === 'skill') { const i = n.title.indexOf(': '); if (i > 0) return n.title.slice(0, i); }
  return n.title;
}

// ---- per-note page memory (the ribbon) and recently read ----
const PAGE_KEY = (id: string) => `aries.library.page.${id}`;
export function savedPage(id: string): number {
  const v = Number(localStorage.getItem(PAGE_KEY(id)));
  return Number.isFinite(v) && v > 0 ? v : 0;
}
export function savePage(id: string, page: number) {
  try { if (page > 0) localStorage.setItem(PAGE_KEY(id), String(page)); else localStorage.removeItem(PAGE_KEY(id)); } catch { /* storage full/blocked */ }
}
const RECENT_KEY = 'aries.library.recent';
export function recentIds(): string[] {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
}
export function pushRecent(id: string): string[] {
  const next = [id, ...recentIds().filter((x) => x !== id)].slice(0, 6);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}
