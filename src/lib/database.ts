// Data access layer. Every hook goes through getDb(), so the storage backend
// lives behind this one interface. The web build stores data in Supabase
// (Postgres + row level security); rows keep the same snake_case shape the
// original desktop SQLite build used.
import { supabase } from '@/lib/supabase';

export interface DatabaseAPI {
  getAll: (table: string) => Promise<Record<string, unknown>[]>;
  getById: (table: string, id: string) => Promise<Record<string, unknown> | null>;
  insert: (table: string, data: Record<string, unknown>) => Promise<string>;
  update: (table: string, id: string, data: Record<string, unknown>) => Promise<void>;
  remove: (table: string, id: string) => Promise<void>;
  removeAll: (table: string) => Promise<void>;

  getUserProfile: () => Promise<Record<string, unknown>>;
  updateUserProfile: (data: Record<string, unknown>) => Promise<void>;
  incrementUserField: (field: string, amount: number) => Promise<number>;

  getSkillTree: () => Promise<Record<string, unknown>>;
  saveSkillTree: (data: unknown) => Promise<void>;

  getSnapshots: (limit: number) => Promise<Record<string, unknown>[]>;
  saveSnapshot: (data: Record<string, unknown>) => Promise<string>;
  deleteSnapshot: (id: string) => Promise<void>;
  deleteOldSnapshots: (keepCount: number) => Promise<void>;
}

const TABLES = new Set([
  'todos', 'habits', 'break_activities', 'contexts', 'activity_logs', 'daily_questions',
  'daily_notes', 'life_compass', 'inbox',
]);
const PAGE = 1000; // PostgREST max_rows
// Identifies this browser tab's writes so realtime echoes of them can be ignored.
export const CLIENT_WRITER = `app:${crypto.randomUUID().slice(0, 8)}`;
const EMPTY_TREE = { nodes: {}, edges: {}, textBoxes: {}, resetCount: 0 };

type ErrorListener = (message: string) => void;
let onError: ErrorListener = () => {};
export function setDatabaseErrorListener(listener: ErrorListener) { onError = listener; }

function table(name: string) {
  if (!TABLES.has(name)) throw new Error(`Unknown table: ${name}`);
  return supabase.from(name);
}

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) {
    const message = `${what}: ${result.error.message}`;
    console.error(message);
    onError(message);
    throw new Error(message);
  }
  return result.data;
}

async function userId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('Not signed in');
  return id;
}

function stripOwner(row: Record<string, unknown>) {
  const { user_id: _owner, ...rest } = row;
  return rest;
}

const supabaseDb: DatabaseAPI = {
  async getAll(name) {
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += PAGE) {
      const page = check(await table(name).select('*').order('id').range(from, from + PAGE - 1), `load ${name}`);
      rows.push(...(page as Record<string, unknown>[]).map(stripOwner));
      if (!page || page.length < PAGE) break;
    }
    return rows;
  },

  async getById(name, id) {
    const row = check(await table(name).select('*').eq('id', id).maybeSingle(), `load ${name}`);
    return row ? stripOwner(row as Record<string, unknown>) : null;
  },

  async insert(name, data) {
    const id = (data.id as string) || crypto.randomUUID();
    check(await table(name).upsert({ ...data, id }), `save ${name}`);
    return id;
  },

  async update(name, id, data) {
    if (Object.keys(data).length === 0) return;
    check(await table(name).update(data).eq('id', id), `update ${name}`);
  },

  async remove(name, id) {
    check(await table(name).delete().eq('id', id), `delete ${name}`);
  },

  async removeAll(name) {
    check(await table(name).delete().eq('user_id', await userId()), `clear ${name}`);
  },

  async getUserProfile() {
    const row = check(await supabase.from('user_profile').select('*').maybeSingle(), 'load profile');
    if (row) return stripOwner(row as Record<string, unknown>);
    // Profiles are created by a sign-up trigger; recover if one is missing.
    const created = check(
      await supabase.from('user_profile').insert({}).select('*').single(),
      'create profile',
    );
    return stripOwner(created as Record<string, unknown>);
  },

  async updateUserProfile(data) {
    if (Object.keys(data).length === 0) return;
    check(await supabase.from('user_profile').update(data).eq('user_id', await userId()), 'update profile');
  },

  async incrementUserField(field, amount) {
    const value = check(
      await supabase.rpc('increment_profile_field', { field, amount }),
      `update ${field}`,
    );
    return Number(value);
  },

  async getSkillTree() {
    const row = check(await supabase.from('skill_tree').select('data').maybeSingle(), 'load skill tree');
    return ((row as { data?: Record<string, unknown> } | null)?.data ?? EMPTY_TREE) as Record<string, unknown>;
  },

  async saveSkillTree(data) {
    check(
      await supabase.from('skill_tree').upsert({ user_id: await userId(), data, last_writer: CLIENT_WRITER }),
      'save skill tree',
    );
  },

  async getSnapshots(limit) {
    const rows = check(
      await supabase.from('skill_tree_snapshots').select('*').order('timestamp', { ascending: false }).limit(limit),
      'load snapshots',
    );
    return (rows as Record<string, unknown>[]).map(stripOwner);
  },

  async saveSnapshot(data) {
    const id = crypto.randomUUID();
    check(
      await supabase.from('skill_tree_snapshots').insert({
        id,
        reset_count: data.resetCount ?? data.reset_count,
        timestamp: data.timestamp,
        data: data.data,
        health: data.health ?? null,
        node_count: data.nodeCount ?? data.node_count ?? null,
        edge_count: data.edgeCount ?? data.edge_count ?? null,
      }),
      'save snapshot',
    );
    return id;
  },

  async deleteSnapshot(id) {
    check(await supabase.from('skill_tree_snapshots').delete().eq('id', id), 'delete snapshot');
  },

  async deleteOldSnapshots(keepCount) {
    const keep = check(
      await supabase.from('skill_tree_snapshots').select('id').order('timestamp', { ascending: false }).limit(keepCount),
      'load snapshots',
    ) as { id: string }[];
    const uid = await userId();
    let query = supabase.from('skill_tree_snapshots').delete().eq('user_id', uid);
    if (keep.length) query = query.not('id', 'in', `(${keep.map(k => `"${k.id}"`).join(',')})`);
    check(await query, 'prune snapshots');
  },
};

export function getDb(): DatabaseAPI {
  return supabaseDb;
}

/**
 * Call `onChange` when rows in `table` change from somewhere other than this tab
 * (an agent, the CLI, another device). Returns an unsubscribe function.
 */
export function subscribeToChanges(
  table: 'skill_tree' | 'todos' | 'inbox' | 'user_profile',
  onChange: (row: Record<string, unknown>) => void,
): () => void {
  const channel = supabase
    .channel(`sync:${table}:${crypto.randomUUID().slice(0, 6)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
      const row = (payload.new && Object.keys(payload.new).length ? payload.new : payload.old) as Record<string, unknown>;
      if (table === 'skill_tree' && row.last_writer === CLIENT_WRITER) return;
      onChange(row);
    })
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}
