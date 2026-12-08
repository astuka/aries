import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { listAllLinks, subscribeToLinks, type LinkTarget, type NoteLink } from '@/lib/library';

type LinkedNote = { linkId: string; id: string; title: string };
type Ctx = { links: NoteLink[]; reload: () => void; notesFor: (type: LinkTarget, id: string) => LinkedNote[] };
const NoteLinksContext = createContext<Ctx | null>(null);

// All note links for the signed-in user, kept live. Small (one row per link), so load once and index.
export function NoteLinksProvider({ children }: { children: ReactNode }) {
  const [links, setLinks] = useState<NoteLink[]>([]);
  const reload = useCallback(() => { listAllLinks().then(setLinks).catch((e) => console.error(e)); }, []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    return subscribeToLinks(() => { if (t) clearTimeout(t); t = setTimeout(reload, 300); });
  }, [reload]);
  const index = useMemo(() => {
    const m = new Map<string, LinkedNote[]>();
    for (const l of links) {
      if (!l.note || l.note.archived_at) continue;
      const k = `${l.target_type}:${l.target_id}`;
      (m.get(k) ?? m.set(k, []).get(k)!).push({ linkId: l.id, id: l.note.id, title: l.note.title });
    }
    return m;
  }, [links]);
  const notesFor = useCallback((type: LinkTarget, id: string) => index.get(`${type}:${id}`) ?? [], [index]);
  return <NoteLinksContext.Provider value={{ links, reload, notesFor }}>{children}</NoteLinksContext.Provider>;
}

const EMPTY: LinkedNote[] = [];
/** Notes linked to a todo / tree node / note. Safe outside the provider (returns nothing). */
export function useLinkedNotes(type: LinkTarget, id: string): LinkedNote[] {
  const ctx = useContext(NoteLinksContext);
  return ctx ? ctx.notesFor(type, id) : EMPTY;
}

export function useNoteLinks() {
  const ctx = useContext(NoteLinksContext);
  if (!ctx) throw new Error('useNoteLinks needs NoteLinksProvider');
  return ctx;
}
