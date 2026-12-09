// A blank card you write on: title, deck (context) as suit chips, repeatable toggle, priority/difficulty pips.
import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Repeat, X } from 'lucide-react';
import { useTodos } from '@/hooks/use-todos';
import { useUser } from '@/hooks/use-user';
import type { Todo } from '@/lib/types';
import { GENERAL, HABITS, suitFor } from './model';
import { suitStyle } from './playing-card';
import { useMedia, PHONE_QUERY } from './use-media';

const LEVELS = ['low', 'medium', 'high'] as const;
const DIFFS = ['easy', 'medium', 'hard'] as const;

export function AddCard({ deckNames, initialDeck, onClose, onCreated }: {
  deckNames: string[];
  initialDeck?: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { addTodo } = useTodos();
  const { contexts, addContext } = useUser();
  const names = [...new Set([...deckNames.filter((n) => n !== HABITS), ...contexts.map((c) => c.name).filter((n) => n !== 'Delay'), 'Fun', GENERAL])];
  const [title, setTitle] = useState('');
  const [deck, setDeck] = useState(initialDeck && initialDeck !== HABITS ? initialDeck : names[0] ?? GENERAL);
  const [newDeck, setNewDeck] = useState('');
  const [repeatable, setRepeatable] = useState(deck === 'Fun');
  const [repeatTouched, setRepeatTouched] = useState(false); // until toggled by hand, Fun = repeatable
  const [priority, setPriority] = useState<Todo['priority']>('medium');
  const [difficulty, setDifficulty] = useState<Todo['difficulty']>('easy');
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const phone = useMedia(PHONE_QUERY);
  useEffect(() => { titleRef.current?.focus(); }, []);
  // iOS: the on-screen keyboard covers the bottom of the layout viewport; lift the sheet above it.
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fn = () => setKb(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    fn();
    vv.addEventListener('resize', fn);
    vv.addEventListener('scroll', fn);
    return () => { vv.removeEventListener('resize', fn); vv.removeEventListener('scroll', fn); };
  }, []);

  const chosen = newDeck.trim() || deck;
  const { icon: Icon } = suitFor(chosen);

  const save = () => {
    const t = title.trim();
    if (!t) { titleRef.current?.focus(); return; }
    const ctx = chosen === GENERAL ? null : chosen;
    let ctxId: string | null = null;
    if (ctx) {
      const hit = contexts.find((c) => c.name.toLowerCase() === ctx.toLowerCase());
      if (hit) ctxId = hit.id; else addContext(ctx);
    }
    const id = addTodo(t, undefined, false, {
      context: ctx, contextId: ctxId, recurrence: repeatable ? 'repeatable' : 'none', priority, difficulty, timesCompleted: 0,
    });
    onCreated(id);
  };

  return (
    <div className="deck-modal-scrim" onPointerDown={onClose} style={kb > 40 ? { paddingBottom: kb } : undefined}>
      <motion.form
        className="deck-write-card"
        style={suitStyle(chosen)}
        initial={phone ? { opacity: 0.6, y: 320 } : { opacity: 0, y: 40, rotate: -4, scale: 0.9 }} animate={{ opacity: 1, y: 0, rotate: phone ? 0 : -1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 28 }}
        onPointerDown={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); save(); }}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose(); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); }}
      >
        <button type="button" className="deck-write-close" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        <div className="deck-write-suit"><Icon className="h-5 w-5" /><span className="font-display">{chosen}</span></div>
        <textarea
          ref={titleRef}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); } }}
          placeholder="Write the card…"
          maxLength={300}
          rows={3}
          className="deck-write-title"
          aria-label="Card title"
        />
        <div className="deck-write-row">
          <span className="deck-write-label">Deck</span>
          <div className="flex flex-wrap gap-1.5">
            {names.map((n) => {
              const S = suitFor(n);
              return (
                <button key={n} type="button" style={suitStyle(n)} className={`deck-chip ${!newDeck.trim() && deck === n ? 'on' : ''}`}
                  onClick={() => { setDeck(n); setNewDeck(''); if (!repeatTouched) setRepeatable(n === 'Fun'); }}>
                  <S.icon className="h-3 w-3" />{n}
                </button>
              );
            })}
            <input value={newDeck} onChange={(e) => setNewDeck(e.target.value)} placeholder="new deck…" maxLength={60} className="deck-chip deck-chip-input" aria-label="New deck name" />
          </div>
        </div>
        <div className="deck-write-row">
          <span className="deck-write-label">Priority</span>
          <div className="deck-pip-picker">
            {LEVELS.map((l, i) => (
              <button key={l} type="button" title={l} className={LEVELS.indexOf(priority as typeof LEVELS[number]) >= i ? 'on' : ''} onClick={() => setPriority(l)} aria-label={`Priority ${l}`} />
            ))}
            <span className="ml-1 text-xs capitalize">{priority}</span>
          </div>
          <span className="deck-write-label sm:ml-4">Difficulty</span>
          <div className="deck-pip-picker deck-pip-picker--diff">
            {DIFFS.map((l, i) => (
              <button key={l} type="button" title={l} className={DIFFS.indexOf(difficulty as typeof DIFFS[number]) >= i ? 'on' : ''} onClick={() => setDifficulty(l)} aria-label={`Difficulty ${l}`} />
            ))}
            <span className="ml-1 text-xs capitalize">{difficulty}</span>
          </div>
        </div>
        <label className="deck-write-repeat">
          <input type="checkbox" checked={repeatable} onChange={(e) => { setRepeatable(e.target.checked); setRepeatTouched(true); }} />
          <Repeat className="h-4 w-4" />
          <span><b>Repeatable</b> · play it as often as you like; it never closes</span>
        </label>
        <div className="flex items-center justify-between pt-1">
          <span className="deck-write-hint text-xs opacity-70">Enter to deal it · Esc to cancel</span>
          <button type="submit" className="deck-write-save font-display">Deal card</button>
        </div>
      </motion.form>
    </div>
  );
}
