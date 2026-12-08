// Skill Tree view: a crystalline sphere-grid of skills (FFX Sphere Grid x Path of Exile passive tree).
// Model + encoding: src/lib/skills.ts (shared with agents). Research: redesign/SKILLS_RESEARCH.md.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Pencil, Settings2, List, Sparkles, Link2, MousePointer2, Plus, HelpCircle, Hexagon } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { currentParam } from '@/lib/app-nav';
import { computeTree, mergeParams, overall, nodeColour, sharpnessLabel, fmtAgo, type ComputedNode, type SkillEvent, type SkillParams, type SkillTrack } from '@/lib/skills';
import * as api from './api';
import { Constellation, type Burst } from './Constellation';
import { DetailCard } from './DetailCard';
import { SettingsPanel } from './SettingsPanel';
import { plantStarter } from './starter';

type Data = { tracks: api.Row<SkillTrack>[]; events: api.Row<SkillEvent>[]; links: api.SkillLink[]; params: Partial<SkillParams> };

const CSS = `
[data-view='skills'] .sk-flow { animation: sk-flow 1.6s linear infinite; }
@keyframes sk-flow { to { stroke-dashoffset: -60; } }
[data-view='skills'] .sk-spin { animation: sk-spin 60s linear infinite; transform-origin: 0 0; }
@keyframes sk-spin { to { transform: rotate(360deg); } }
[data-view='skills'] .sk-pulse { animation: sk-pulse 2.2s ease-in-out infinite; transform-origin: 0 0; transform-box: view-box; }
@keyframes sk-pulse { 0%,100% { opacity: .25; } 50% { opacity: .95; } }
[data-view='skills'] .sk-breathe { animation: sk-breathe 3.6s ease-in-out infinite; }
@keyframes sk-breathe { 0%,100% { opacity: .55; } 50% { opacity: .85; } }
@media (prefers-reduced-motion: reduce) { [data-view='skills'] .sk-flow, [data-view='skills'] .sk-spin, [data-view='skills'] .sk-pulse, [data-view='skills'] .sk-breathe { animation: none; } }
`;

function ancestors(nodes: Record<string, ComputedNode>, id: string) {
  const out: string[] = []; let cur: ComputedNode | undefined = nodes[id];
  while (cur && out.length < 30) { out.push(cur.id); cur = cur.parent_id ? nodes[cur.parent_id] : undefined; }
  return out;
}

export function SkillTreeView() {
  const { toast } = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [selected, setSelected] = useState<string | null>(() => currentParam('skill'));
  const [focusId, setFocusId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [tool, setTool] = useState<'select' | 'connect'>('select');
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [mode, setMode] = useState<'map' | 'list'>('map');
  const [settings, setSettings] = useState(false);
  const [legend, setLegend] = useState(true);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [fitSignal, setFitSignal] = useState(0);
  const burstKey = useRef(1);

  const reload = useCallback(async () => {
    try { setData(await api.loadAll()); setNow(new Date()); setError(null); }
    catch (e) { setError(String(e instanceof Error ? e.message : e)); }
  }, []);
  useEffect(() => { void reload(); return api.subscribeSkills(() => void reload()); }, [reload]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t); }, []);

  const params = useMemo(() => mergeParams(data?.params), [data?.params]);
  const nodes = useMemo(() => (data ? computeTree(data.tracks, data.events, { params, now }) : {}), [data, params, now]);
  const core = useMemo(() => { const o = overall(nodes, params); return { hours: o.hours, days: o.practiceDays, levels: o.levelSum }; }, [nodes, params]);
  const sel = selected ? nodes[selected] : undefined;

  // Celebrate level-ups for the node and its ancestors after a write.
  const celebrate = useCallback((before: Record<string, ComputedNode>, after: Record<string, ComputedNode>, id: string) => {
    const ups = ancestors(after, id).filter((a) => before[a] && after[a].kind !== 'milestone' && after[a].stats.level > before[a].stats.level);
    if (!ups.length) return;
    const add = ups.map((a) => ({ key: burstKey.current++, id: a, level: after[a].stats.level }));
    setBursts((b) => [...b, ...add]);
    setTimeout(() => setBursts((b) => b.filter((x) => !add.some((y) => y.key === x.key))), 2600);
    toast({ title: `Level up! ${after[ups[0]].name} ${before[ups[0]].stats.level} → ${after[ups[0]].stats.level}`, description: ups.slice(1).map((a) => `${after[a].name} → Lv ${after[a].stats.level}`).join(' · ') || after[ups[0]].stats.stage });
  }, [toast]);

  const mutate = useCallback(async (id: string | null, f: () => Promise<unknown>) => {
    const before = nodes;
    try {
      await f();
      const fresh = await api.loadAll();
      setData(fresh); const t = new Date(); setNow(t);
      if (id) celebrate(before, computeTree(fresh.tracks, fresh.events, { params: mergeParams(fresh.params), now: t }), id);
    } catch (e) { toast({ variant: 'destructive', title: 'Skill tree', description: String(e instanceof Error ? e.message : e) }); }
  }, [nodes, celebrate, toast]);

  const select = useCallback((id: string | null) => {
    setSelected(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('skill', id); else url.searchParams.delete('skill');
    window.history.replaceState(null, '', url);
  }, []);
  const focus = (id: string) => { select(id); setFocusId(null); requestAnimationFrame(() => setFocusId(id)); };

  // Keyboard: Esc closes, E edit, F fit, L ledger, ? legend.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') { if (settings) setSettings(false); else if (connectFrom) setConnectFrom(null); else select(null); }
      else if (e.key === 'e') setEditing((v) => !v);
      else if (e.key === 'f') setFitSignal((n) => n + 1);
      else if (e.key === 'l') setMode((m) => (m === 'map' ? 'list' : 'map'));
      else if (e.key === '?') setLegend((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settings, connectFrom, select]);

  const onConnectPick = async (id: string) => {
    if (!connectFrom) { setConnectFrom(id); return; }
    if (connectFrom === id) { setConnectFrom(null); return; }
    const [a, b] = connectFrom < id ? [connectFrom, id] : [id, connectFrom];
    const existing = data?.links.find((l) => l.a === a && l.b === b);
    setConnectFrom(null);
    await mutate(null, () => (existing ? api.removeLink(existing.id) : api.addLink(a, b)));
    toast({ title: existing ? 'Disconnected' : 'Connected', description: `${nodes[a]?.name} ↔ ${nodes[b]?.name}` });
  };

  const addCategory = async () => {
    const name = prompt('New category (e.g. Piano, Climbing):')?.trim();
    if (!name) return;
    const hues = Object.values(nodes).filter((n) => n.kind === 'category').map((n) => n.hueResolved);
    let best = 0, bestD = -1;
    for (let h = 0; h < 360; h += 5) { const d = Math.min(999, ...hues.map((x) => Math.min(Math.abs(x - h), 360 - Math.abs(x - h)))); if (d > bestD) { bestD = d; best = h; } }
    await mutate(null, () => api.addTrack({ name, kind: 'category', hue: best, sort: hues.length }));
  };

  const empty = data && data.tracks.length === 0;
  const lit = Object.values(nodes).filter((n) => n.kind !== 'milestone' && n.stats.xp > 0).length;
  const achieved = Object.values(nodes).filter((n) => n.status === 'achieved').length;

  return (
    <div data-view="skills" className="relative h-full w-full overflow-hidden" style={{ background: 'oklch(0.1 0.02 285)' }}>
      <style>{CSS}</style>
      {mode === 'map' && data && !empty && (
        <Constellation nodes={nodes} links={data.links} params={params} selected={selected} onSelect={select}
          editing={editing} tool={tool} connectFrom={connectFrom} onConnectPick={onConnectPick}
          onMove={(id, pt) => void mutate(null, () => api.updateTrack(id, { x: pt.x, y: pt.y }))}
          bursts={bursts} core={core} fitSignal={fitSignal} focusId={focusId} />
      )}
      {mode === 'list' && data && <Ledger nodes={nodes} params={params} onPick={(id) => { setMode('map'); focus(id); }} onQuickLog={(id, m) => void mutate(id, () => api.addEvent({ skill_id: id, kind: 'practice', minutes: m, intensity: 2 }))} />}

      {/* top bar */}
      <div className="pointer-events-none absolute left-0 right-0 top-0 z-10 flex items-start gap-3 p-4">
        <div className="pointer-events-auto">
          <h1 className="font-display flex items-center gap-2 text-3xl tracking-wide" style={{ color: 'hsl(var(--view-accent))', textShadow: '0 0 18px hsl(var(--view-accent) / 0.4)' }}>
            <Hexagon size={22} /> Skill Tree
          </h1>
          <div className="text-xs text-muted-foreground">{lit} skills lit · {achieved} milestones</div>
        </div>
        <div className="pointer-events-auto ml-auto flex items-center gap-1 rounded-lg border border-white/10 bg-black/40 p-1" style={{ marginRight: sel && mode === 'map' ? 372 : 0, transition: 'margin 200ms' }}>
          <Btn on={mode === 'list'} onClick={() => setMode((m) => (m === 'map' ? 'list' : 'map'))} title="Ledger list (L)"><List size={16} /><span>Ledger</span></Btn>
          <Btn on={editing} onClick={() => { setEditing((v) => !v); setTool('select'); setConnectFrom(null); }} title="Edit mode (E): drag nodes, connect, add"><Pencil size={16} /><span>Edit</span></Btn>
          {editing && <>
            <Btn on={tool === 'select'} onClick={() => { setTool('select'); setConnectFrom(null); }} title="Move nodes"><MousePointer2 size={16} /></Btn>
            <Btn on={tool === 'connect'} onClick={() => setTool('connect')} title="Connect two nodes (click again to disconnect)"><Link2 size={16} /></Btn>
            <Btn onClick={addCategory} title="New category"><Plus size={16} /><span>Category</span></Btn>
          </>}
          <Btn onClick={() => setSettings(true)} title="Skill model parameters"><Settings2 size={16} /></Btn>
          <Btn on={legend} onClick={() => setLegend((v) => !v)} title="Legend (?)"><HelpCircle size={16} /></Btn>
        </div>
      </div>

      {editing && mode === 'map' && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-10 -translate-x-1/2 rounded-full border border-white/10 bg-black/50 px-3 py-1 text-xs text-muted-foreground">
          {tool === 'connect' ? (connectFrom ? `Connecting from ${nodes[connectFrom]?.name}: pick a second node` : 'Pick two nodes to connect or disconnect') : 'Drag nodes to arrange · select a node to rename, add sub-skills or archive'}
        </div>
      )}

      {legend && mode === 'map' && !empty && (
        <div className="absolute bottom-4 left-16 z-10 flex flex-wrap gap-x-4 gap-y-1 rounded-lg border border-white/10 bg-black/45 px-3 py-2 text-[11px] text-muted-foreground">
          <Legend swatch={<span className="flex gap-0.5">{[25, 60, 145, 200, 290].map((h) => <i key={h} className="h-3 w-2 rounded-sm" style={{ background: `oklch(0.7 0.14 ${h})` }} />)}</span>} label="Hue = discipline" />
          <Legend swatch={<span className="flex gap-0.5">{[0.42, 0.55, 0.68, 0.8, 0.9].map((l) => <i key={l} className="h-3 w-2 rounded-sm" style={{ background: `oklch(${l} 0.14 290)` }} />)}</span>} label="Brightness = level" />
          <Legend swatch={<span className="flex gap-0.5">{[0.19, 0.14, 0.09, 0.04].map((c) => <i key={c} className="h-3 w-2 rounded-sm" style={{ background: `oklch(0.7 ${c} 290)` }} />)}</span>} label="Colour fades = rust" />
          <Legend swatch={<i className="h-3 w-3 rounded-full" style={{ background: 'oklch(0.85 0.15 290)', boxShadow: '0 0 8px 3px oklch(0.8 0.15 290 / .7)' }} />} label="Glow = practised lately" />
          <Legend swatch={<i className="h-2.5 w-2.5 rotate-45 border border-dashed border-white/50" />} label="Milestone gate" />
          <Legend swatch={<i className="h-3 w-3 rounded-full border-2 border-white/60" style={{ borderRightColor: 'transparent', borderBottomColor: 'transparent' }} />} label="Ring = to next level" />
        </div>
      )}

      {empty && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="max-w-md text-center">
            <Sparkles className="mx-auto mb-3" style={{ color: 'hsl(var(--view-accent))' }} />
            <h2 className="font-display text-3xl">An empty sphere grid</h2>
            <p className="mt-2 text-sm text-muted-foreground">Plant the starter constellation (Art, Chinese, Japanese, 3D Modeling, Music, Writing, Game Dev, with sub-skills and milestone gates), or start from a single category. Nothing is logged for you.</p>
            <div className="mt-4 flex justify-center gap-2">
              <button className="tactile rounded-md px-4 py-2 font-display" style={{ background: 'hsl(var(--view-accent))', color: 'oklch(0.15 0.02 285)' }} onClick={() => void mutate(null, () => plantStarter(new Set(data!.tracks.map((t) => t.name.toLowerCase()))))}>Plant starter tree</button>
              <button className="tactile rounded-md border border-white/15 px-4 py-2" onClick={addCategory}>New category</button>
            </div>
          </div>
        </div>
      )}
      {!data && !error && <div className="absolute inset-0 grid place-items-center text-muted-foreground">Charging crystals…</div>}
      {error && <div className="absolute inset-0 grid place-items-center p-8 text-center text-sm text-red-300">Could not load the skill tree: {error}</div>}

      <AnimatePresence>
        {sel && mode === 'map' && data && (
          <DetailCard key={sel.id} node={sel} nodes={nodes} events={data.events} params={params} editing={editing}
            onClose={() => select(null)} onSelect={(id) => focus(id)}
            onLog={(minutes, intensity, note) => mutate(sel.id, () => api.addEvent({ skill_id: sel.id, kind: 'practice', minutes, intensity, note: note || null }))}
            onAdjust={(hours, note) => mutate(sel.id, () => api.addEvent({ skill_id: sel.id, kind: 'adjust', minutes: null, intensity: null, xp: Math.round(hours * 60), note }))}
            onMilestone={(name, fw, lv, unlock, done) => mutate(sel.id, async () => {
              const t = await api.addTrack({ name, kind: 'milestone', parent_id: sel.id, framework: fw, framework_level: lv, unlock_level: unlock, sort: 100 + sel.childIds.length });
              if (done) await api.addEvent({ skill_id: t.id, kind: fw && lv ? 'assessment' : 'milestone', minutes: null, intensity: null, framework: fw, framework_level: lv });
            })}
            onAchieve={(id) => mutate(nodes[id]?.parent_id ?? id, async () => {
              const m = nodes[id];
              await api.addEvent({ skill_id: id, kind: m.framework && m.framework_level ? 'assessment' : 'milestone', minutes: null, intensity: null, framework: m.framework ?? null, framework_level: m.framework_level ?? null });
              toast({ title: `★ ${m.name}`, description: 'Milestone achieved' });
            })}
            onDeleteEvent={(id) => mutate(null, () => api.deleteEvent(id))}
            onUpdate={(patch) => mutate(null, () => api.updateTrack(sel.id, patch as Partial<SkillTrack>))}
            onAddChild={(name) => mutate(null, () => api.addTrack({ name, kind: 'skill', parent_id: sel.id, decay: sel.decay ?? 1, sort: sel.childIds.length }))}
            onArchive={async () => { const id = sel.id; select(null); await mutate(null, () => api.archiveTrack(id)); }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {settings && <SettingsPanel params={params} onClose={() => setSettings(false)} onSave={(p) => mutate(null, () => api.saveParams(p))} />}
      </AnimatePresence>
    </div>
  );
}

function Btn({ on, onClick, title, children }: { on?: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={title} aria-pressed={on}
      className={`tactile flex h-8 items-center gap-1.5 rounded-md px-2 text-xs ${on ? 'bg-view-accent text-[oklch(0.15_0.02_285)]' : 'text-foreground/80 hover:bg-white/10'}`}>
      {children}
    </button>
  );
}

function Legend({ swatch, label }: { swatch: React.ReactNode; label: string }) {
  return <span className="flex items-center gap-1.5">{swatch}{label}</span>;
}

/** Fast practical path: every skill in one sortable ledger with quick-log buttons. */
function Ledger({ nodes, params, onPick, onQuickLog }: { nodes: Record<string, ComputedNode>; params: SkillParams; onPick: (id: string) => void; onQuickLog: (id: string, minutes: number) => void }) {
  const [sort, setSort] = useState<'tree' | 'level' | 'rust' | 'recent'>('tree');
  const order = (pid: string | null, depth: number): ComputedNode[] => Object.values(nodes)
    .filter((n) => n.kind !== 'milestone' && ((n.parent_id ?? null) === pid || (pid === null && !!n.parent_id && !nodes[n.parent_id])))
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name))
    .flatMap((n) => [n, ...(depth < 10 ? order(n.id, depth + 1) : [])]);
  let rows = order(null, 0);
  if (sort === 'level') rows = [...rows].sort((a, b) => b.stats.xp - a.stats.xp);
  if (sort === 'rust') rows = [...rows].filter((n) => n.stats.xp > 0).sort((a, b) => a.stats.sharpness - b.stats.sharpness);
  if (sort === 'recent') rows = [...rows].sort((a, b) => (a.stats.daysSince ?? 1e9) - (b.stats.daysSince ?? 1e9));
  return (
    <div className="absolute inset-0 overflow-y-auto px-6 pb-10 pt-24">
      <div className="mx-auto max-w-4xl">
        <div className="mb-2 flex gap-1 text-xs">
          {(['tree', 'level', 'rust', 'recent'] as const).map((s) => (
            <button key={s} onClick={() => setSort(s)} className={`rounded px-2 py-1 ${sort === s ? 'bg-view-accent text-[oklch(0.15_0.02_285)]' : 'bg-white/5 hover:bg-white/10'}`}>{s === 'rust' ? 'Rustiest' : s === 'recent' ? 'Recent' : s === 'level' ? 'Highest' : 'Tree'}</button>
          ))}
        </div>
        <table className="w-full text-sm">
          <thead className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr><th className="py-1">Skill</th><th>Level</th><th className="w-48">Progress</th><th className="pl-4">Sharpness</th><th>Last</th><th className="text-right">Quick log</th></tr>
          </thead>
          <tbody>
            {rows.map((n) => {
              const c = nodeColour(n.stats, n.hueResolved, params);
              return (
                <tr key={n.id} className="border-t border-white/5 hover:bg-white/[0.03]">
                  <td className="py-1.5" style={{ paddingLeft: sort === 'tree' ? n.depth * 18 : 0 }}>
                    <button onClick={() => onPick(n.id)} className="flex items-center gap-2 hover:underline">
                      <span className={n.kind === 'category' ? 'h-3 w-3 rotate-45' : 'h-2.5 w-2.5 rounded-full'} style={{ background: c.fill, boxShadow: n.stats.glow > 0.2 ? `0 0 8px oklch(0.8 0.15 ${n.hueResolved} / ${n.stats.glow})` : undefined }} />
                      <span className={n.kind === 'category' ? 'font-display text-base' : ''}>{n.name}</span>
                    </button>
                  </td>
                  <td className="font-display" style={{ color: `oklch(0.85 0.1 ${n.hueResolved})` }}>{n.stats.xp > 0 ? n.stats.level : '—'} <span className="text-[10px] text-muted-foreground">{n.stats.xp > 0 ? n.stats.stage : ''}</span></td>
                  <td><div className="h-1.5 rounded bg-black/50"><motion.div className="h-full rounded" initial={false} animate={{ width: `${n.stats.progress * 100}%` }} style={{ background: `oklch(0.75 0.13 ${n.hueResolved})` }} /></div></td>
                  <td className="pl-4 text-xs">{n.stats.xp > 0 ? `${Math.round(n.stats.sharpness * 100)}% ${sharpnessLabel(n.stats.sharpness)}` : '—'}</td>
                  <td className="text-xs text-muted-foreground">{fmtAgo(n.stats.daysSince)}</td>
                  <td className="text-right">
                    {[15, 30, 60].map((m) => <button key={m} onClick={() => onQuickLog(n.id, m)} className="tactile ml-1 rounded bg-white/5 px-1.5 py-0.5 text-[11px] hover:bg-white/15">+{m}m</button>)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
