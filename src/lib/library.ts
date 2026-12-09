// Library (notes) data access. Same tables and search functions the agent API uses.
import { supabase } from '@/lib/supabase';

export const NOTE_KINDS = ['fiction', 'note', 'doc', 'reference', 'skill', 'log'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

/** Fiction shortlist order: the `shortlist-<n>` tag (1 = highest priority); unranked books sort after. */
export function shortlistRank(n: Pick<LibraryNote, 'tags'>): number {
  for (const t of n.tags) { const m = /^shortlist-(\d{1,4})$/.exec(t); if (m) return Number(m[1]); }
  return Number.POSITIVE_INFINITY;
}

/** Notes bodies are capped at 200k characters (database check + agent API). */
export const MAX_NOTE_BODY = 200000;

export type LibraryHit = {
  id: string; slug: string | null; title: string; kind: NoteKind; tags: string[]; context: string | null;
  visibility: 'private' | 'public'; pinned: boolean; archived: boolean; updated_at: string; version: number; snippet: string;
};

export type LibraryNote = {
  id: string; slug: string | null; title: string; body: string; kind: NoteKind; tags: string[]; context: string | null;
  visibility: 'private' | 'public'; source: string | null; pinned: boolean; archived_at: string | null;
  created_at: string; updated_at: string; updated_by: string | null; version: number;
};

const COLS = 'id,slug,title,body,kind,tags,context,visibility,source,pinned,archived_at,created_at,updated_at,updated_by,version';

function check<T>(res: { data: T; error: { message: string; code?: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

export async function searchLibrary(q: string, kind: NoteKind | null, tag: string | null, includeArchived = false): Promise<LibraryHit[]> {
  return check(await supabase.rpc('search_notes', {
    q, p_kind: kind, p_tags: tag ? [tag] : null, p_include_archived: includeArchived, p_limit: 100,
  }), 'search library') as LibraryHit[];
}

export async function getNote(id: string): Promise<LibraryNote> {
  return check(await supabase.from('notes').select(COLS).eq('id', id).single(), 'load note') as LibraryNote;
}

export async function listTags(): Promise<string[]> {
  const rows = check(await supabase.from('notes').select('tags').is('archived_at', null), 'load tags') as { tags: string[] }[];
  const count: Record<string, number> = {};
  for (const r of rows) for (const t of r.tags ?? []) count[t] = (count[t] ?? 0) + 1;
  return Object.keys(count).sort((a, b) => count[b] - count[a]);
}

export function slugify(text: string) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'note';
}

export function parseTags(text: string) {
  return [...new Set(text.split(',').map((t) => t.trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean))];
}

export async function createNote(fields: { title: string; body: string; kind: NoteKind; tags: string[] }): Promise<LibraryNote> {
  const base = slugify(fields.title);
  for (let i = 1; i < 50; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const res = await supabase.from('notes').insert({ ...fields, slug, source: 'jacob', updated_by: 'app' }).select(COLS).single();
    if (res.error?.code === '23505') continue; // slug taken
    return check(res, 'create note') as LibraryNote;
  }
  throw new Error('create note: no free slug');
}

/** Save with compare-and-swap on version; returns null when someone (an agent) saved a newer version first. */
export async function saveNote(note: LibraryNote, patch: Partial<Pick<LibraryNote, 'title' | 'body' | 'kind' | 'tags' | 'pinned' | 'archived_at' | 'visibility'>>): Promise<LibraryNote | null> {
  const rows = check(
    await supabase.from('notes').update({ ...patch, updated_by: 'app' }).eq('id', note.id).eq('version', note.version).select(COLS),
    'save note',
  ) as LibraryNote[];
  return rows[0] ?? null;
}

export async function deleteNote(id: string) {
  check(await supabase.from('notes').delete().eq('id', id), 'delete note');
}

export function subscribeToNotes(onChange: () => void): () => void {
  const channel = supabase
    .channel(`sync:notes:${crypto.randomUUID().slice(0, 6)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, () => onChange())
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}

// ---------- links ----------
export type LinkTarget = 'todo' | 'node' | 'note' | 'url';
export type NoteLink = { id: string; note_id: string; target_type: LinkTarget; target_id: string; note: { id: string; title: string; archived_at: string | null } | null };

export async function listAllLinks(): Promise<NoteLink[]> {
  const rows = check(
    await supabase.from('note_links').select('id,note_id,target_type,target_id,note:notes(id,title,archived_at)'),
    'load note links',
  ) as unknown as NoteLink[];
  return rows;
}

export async function addLink(noteId: string, targetType: LinkTarget, targetId: string) {
  check(
    await supabase.from('note_links').upsert({ note_id: noteId, target_type: targetType, target_id: targetId }, { onConflict: 'note_id,target_type,target_id', ignoreDuplicates: true }),
    'add link',
  );
}

export async function removeLink(id: string) {
  check(await supabase.from('note_links').delete().eq('id', id), 'remove link');
}

export function subscribeToLinks(onChange: () => void): () => void {
  const channel = supabase
    .channel(`sync:note_links:${crypto.randomUUID().slice(0, 6)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'note_links' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, () => onChange())
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}
