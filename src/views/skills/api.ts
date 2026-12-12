// Skill Tree data access (tables from migration 20261208080000_skills.sql). RLS scopes everything to the user.
import { supabase } from '@/lib/supabase';
import type { SkillEvent, SkillParams, SkillTrack } from '@/lib/skills';

export type SkillLink = { id: string; a: string; b: string };
export type Row<T> = T & { id: string };

const TRACK_COLS = 'id,parent_id,name,kind,hue,icon,description,x,y,framework,framework_level,unlock_level,xp_reward,decay,sort,archived_at';
const EVENT_COLS = 'id,skill_id,kind,minutes,intensity,xp,framework,framework_level,note,source,occurred_at';

function check<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

export async function loadAll() {
  const [t, e, l, s] = await Promise.all([
    supabase.from('skill_tracks').select(TRACK_COLS).is('archived_at', null).order('sort'),
    supabase.from('skill_events').select(EVENT_COLS).order('occurred_at', { ascending: true }).limit(20000),
    supabase.from('skill_links').select('id,a,b'),
    supabase.from('skill_settings').select('params').maybeSingle(),
  ]);
  return {
    tracks: check(t, 'load skills') as Row<SkillTrack>[],
    events: check(e, 'load skill events') as Row<SkillEvent>[],
    links: check(l, 'load skill links') as SkillLink[],
    params: ((check(s, 'load skill settings') as { params?: Partial<SkillParams> } | null)?.params ?? {}) as Partial<SkillParams>,
  };
}

export async function addEvent(ev: Omit<SkillEvent, 'occurred_at'> & { occurred_at?: string }) {
  return check(await supabase.from('skill_events').insert({ source: 'app', ...ev }).select(EVENT_COLS).single(), 'log') as Row<SkillEvent>;
}

export async function deleteEvent(id: string) {
  check(await supabase.from('skill_events').delete().eq('id', id), 'delete event');
}

export async function addTrack(t: Partial<SkillTrack> & { name: string; kind: SkillTrack['kind'] }) {
  return check(await supabase.from('skill_tracks').insert(t).select(TRACK_COLS).single(), 'add skill') as Row<SkillTrack>;
}

export async function updateTrack(id: string, patch: Partial<SkillTrack>) {
  check(await supabase.from('skill_tracks').update(patch).eq('id', id), 'update skill');
}

export async function updateTracks(patches: Array<{ id: string; patch: Partial<SkillTrack> }>) {
  if (!patches.length) return;
  await Promise.all(patches.map(({ id, patch }) => updateTrack(id, patch)));
}

export type ArchivedSkillBatch = {
  ids: string[];
  reparented: Array<{ id: string; prevParentId: string | null }>;
};

export async function archiveTrack(id: string) {
  // Children move up to the archived node's parent so nothing is orphaned off-screen.
  const row = check(await supabase.from('skill_tracks').select('parent_id').eq('id', id).single(), 'load skill') as { parent_id: string | null };
  check(await supabase.from('skill_tracks').update({ parent_id: row.parent_id }).eq('parent_id', id), 'reparent');
  check(await supabase.from('skill_tracks').update({ archived_at: new Date().toISOString() }).eq('id', id), 'archive skill');
}

export async function archiveTracks(ids: string[]): Promise<ArchivedSkillBatch> {
  const unique = [...new Set(ids)];
  if (!unique.length) return { ids: [], reparented: [] };
  const rows = check(
    await supabase.from('skill_tracks').select('id,parent_id').is('archived_at', null),
    'load skills',
  ) as Array<{ id: string; parent_id: string | null }>;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const removing = new Set(unique.filter((id) => byId.has(id)));
  if (!removing.size) return { ids: [], reparented: [] };

  const survivingAncestor = (startParent: string | null): string | null => {
    let cur = startParent;
    let guard = 0;
    while (cur && removing.has(cur) && guard++ < 40) cur = byId.get(cur)?.parent_id ?? null;
    return cur;
  };

  const reparented: Array<{ id: string; prevParentId: string | null }> = [];
  for (const r of rows) {
    if (removing.has(r.id)) continue;
    if (r.parent_id && removing.has(r.parent_id)) {
      const nextParent = survivingAncestor(r.parent_id);
      reparented.push({ id: r.id, prevParentId: r.parent_id });
      check(await supabase.from('skill_tracks').update({ parent_id: nextParent }).eq('id', r.id), 'reparent');
    }
  }
  const now = new Date().toISOString();
  check(await supabase.from('skill_tracks').update({ archived_at: now }).in('id', [...removing]), 'archive skills');
  return { ids: [...removing], reparented };
}

export async function restoreTracks(batch: ArchivedSkillBatch) {
  if (!batch.ids.length) return;
  check(await supabase.from('skill_tracks').update({ archived_at: null }).in('id', batch.ids), 'restore skills');
  await Promise.all(
    batch.reparented.map((r) =>
      supabase.from('skill_tracks').update({ parent_id: r.prevParentId }).eq('id', r.id).then((res) => check(res, 'restore parent')),
    ),
  );
}

export async function addLink(a: string, b: string) {
  const [x, y] = a < b ? [a, b] : [b, a];
  check(await supabase.from('skill_links').upsert({ a: x, b: y }, { onConflict: 'user_id,a,b', ignoreDuplicates: true }), 'connect');
}

export async function removeLink(id: string) {
  check(await supabase.from('skill_links').delete().eq('id', id), 'disconnect');
}

export async function saveParams(params: Partial<SkillParams>) {
  check(await supabase.from('skill_settings').upsert({ params, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }), 'save settings');
}

export function subscribeSkills(onChange: () => void): () => void {
  const channel = supabase
    .channel(`sync:skills:${crypto.randomUUID().slice(0, 6)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'skill_events' }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'skill_tracks' }, () => onChange())
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}
