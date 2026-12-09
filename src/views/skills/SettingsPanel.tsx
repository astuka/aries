// Editable model parameters (stored in skill_settings.params, shared with agents).
import { useState } from 'react';
import { motion } from 'motion/react';
import { X, RotateCcw } from 'lucide-react';
import { MapSheet } from './MapSheet';
import { DEFAULT_PARAMS, INTENSITY_LABELS, STAGES, mergeParams, xpForLevel, fmtHours, type SkillParams } from '@/lib/skills';

type NumKey = Exclude<keyof SkillParams, 'intensity'>;
const FIELDS: { key: NumKey; label: string; hint: string; step: number; min: number; max: number }[] = [
  { key: 'hoursCoef', label: 'Curve scale', hint: 'hours(L) = scale × (L−1)^exponent', step: 0.01, min: 0.005, max: 5 },
  { key: 'exponent', label: 'Curve exponent', hint: '3 = cubic: early levels fast, mastery ~10,000 h', step: 0.1, min: 1, max: 5 },
  { key: 'softCapMin', label: 'Daily soft cap (min)', hint: 'Full credit per skill per day up to this, then diminishing (max 2×)', step: 10, min: 10, max: 600 },
  { key: 'milestoneXp', label: 'Milestone XP', hint: 'Default XP for an achieved milestone', step: 10, min: 0, max: 100000 },
  { key: 'stabilityDays', label: 'Base stability (days)', hint: 'Days until a brand-new skill dulls to 90%', step: 0.5, min: 0.5, max: 60 },
  { key: 'stabilityHoursPow', label: 'Stability growth', hint: 'Stability × (1 + hours)^this', step: 0.05, min: 0, max: 1.5 },
  { key: 'spacingBonus', label: 'Spacing bonus', hint: 'Extra stability when practice is spread over ≥20 of the last 60 days', step: 0.1, min: 0, max: 3 },
  { key: 'sharpFloor', label: 'Sharpness floor', hint: 'Skills never dull below this', step: 0.05, min: 0, max: 0.9 },
  { key: 'glowDays', label: 'Glow days', hint: 'How long a node keeps glowing after practice', step: 0.5, min: 0.5, max: 30 },
  { key: 'stageSize', label: 'Levels per stage', hint: 'Dreyfus stages: Novice → Master', step: 1, min: 2, max: 50 },
];

export function SettingsPanel({ params, onSave, onClose, sheet }: { params: SkillParams; onSave: (p: Partial<SkillParams>) => Promise<void>; onClose: () => void; sheet?: boolean }) {
  const [draft, setDraft] = useState<SkillParams>(params);
  const [busy, setBusy] = useState(false);
  const p = mergeParams(draft);
  const levels = [5, 10, 20, 30, 40, 50];
  const head = (
    <div data-sheet-drag={sheet ? '' : undefined} className={`mb-3 flex items-center justify-between ${sheet ? 'touch-none' : ''}`}>
      <h2 className="font-display text-2xl">Skill model</h2>
      <button onClick={onClose} aria-label="Close" className="sk-close rounded p-1 hover:bg-black/10"><X size={18} /></button>
    </div>
  );
  const body = (<>
      <p className="mb-3 text-xs opacity-75">XP = effective practice minutes (minutes × intensity weight, soft-capped per day). Rust lowers sharpness, never XP. These settings are shared with agents.</p>
      <div className="grid grid-cols-1 gap-x-4 gap-y-2 min-[480px]:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.key} className="block" title={f.hint}>
            <span className="text-xs font-semibold">{f.label}</span>
            <input type="number" inputMode="decimal" step={f.step} min={f.min} max={f.max} value={draft[f.key]}
              onChange={(e) => setDraft({ ...draft, [f.key]: Math.min(f.max, Math.max(f.min, Number(e.target.value) || f.min)) })}
              className="mt-0.5 w-full rounded border border-[hsl(var(--paper-edge))] bg-white/50 px-2 py-1" />
            <span className="block text-[10px] leading-tight opacity-60">{f.hint}</span>
          </label>
        ))}
      </div>
      <div className="mt-3">
        <span className="text-xs font-semibold">Intensity weights</span>
        <div className="mt-1 grid grid-cols-4 gap-2">
          {INTENSITY_LABELS.map((l, i) => (
            <label key={l} className="text-[11px]">{l}
              <input type="number" inputMode="decimal" step={0.05} min={0} max={5} value={draft.intensity[i]}
                onChange={(e) => { const v = [...draft.intensity] as SkillParams['intensity']; v[i] = Math.max(0, Number(e.target.value) || 0); setDraft({ ...draft, intensity: v }); }}
                className="w-full rounded border border-[hsl(var(--paper-edge))] bg-white/50 px-2 py-1" />
            </label>
          ))}
        </div>
      </div>
      <div className="mt-3 rounded border border-[hsl(var(--paper-edge))] bg-white/30 p-2 text-xs">
        <div className="mb-1 font-semibold">Curve preview</div>
        <div className="grid grid-cols-6 gap-1 text-center">
          {levels.map((L) => (
            <div key={L}><div className="font-display text-base">Lv {L}</div><div>{fmtHours(xpForLevel(L, p) / 60)}</div><div className="text-[10px] opacity-60">{STAGES[Math.min(STAGES.length - 1, Math.floor(L / p.stageSize))]}</div></div>
          ))}
        </div>
      </div>
  </>);
  const actions = (
    <div className={`flex justify-between ${sheet ? 'border-t border-[hsl(var(--paper-edge))] px-5 py-3' : 'mt-4'}`}>
      <button onClick={() => setDraft(DEFAULT_PARAMS)} className="sk-chip tactile flex items-center gap-1 rounded px-3 py-1.5 text-xs hover:bg-black/10"><RotateCcw size={12} /> Defaults</button>
      <button disabled={busy} onClick={async () => { setBusy(true); try { await onSave(draft); onClose(); } finally { setBusy(false); } }}
        className="sk-chip tactile rounded px-4 py-1.5 font-display text-paper" style={{ background: 'hsl(var(--brass-dark))', color: 'hsl(var(--paper))' }}>Save</button>
    </div>
  );
  if (sheet) {
    return (
      <MapSheet label="Skill model settings" onClose={onClose} className="paper text-sm" handleClass="bg-black/25" initial="full">
        <div className="px-5">{head}</div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">{body}</div>
        {actions}
      </MapSheet>
    );
  }
  return (
    <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }}
      className="paper absolute left-1/2 top-16 z-30 max-h-[calc(100%-5rem)] w-[560px] max-w-[92vw] -translate-x-1/2 overflow-y-auto rounded-lg p-5 text-sm" style={{ rotate: '-0.4deg' }}>
      {head}{body}{actions}
    </motion.div>
  );
}
