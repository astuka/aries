// Dense list mode: the same decks as plain rows, for fast practical work (reuses the Tasks TodoItem).
import { Repeat, Check } from 'lucide-react';
import { TodoItem } from '@/components/todos/shared';
import { useSkillTree } from '@/hooks/use-skill-tree';
import type { Deck } from './model';
import { suitFor } from './model';

export function ListMode({ decks, query, topPad = 80 }: { decks: Deck[]; query: string; topPad?: number }) {
  const { toggleNodeCheck } = useSkillTree();
  const q = query.trim().toLowerCase();
  const shown = decks
    .map((d) => ({ ...d, cards: q ? d.cards.filter((c) => `${c.title} ${c.description ?? ''}`.toLowerCase().includes(q)) : d.cards }))
    .filter((d) => d.cards.length);
  return (
    <div className="deck-list-scroll absolute inset-0 overflow-y-auto px-3 sm:px-4 md:px-10" style={{ paddingTop: topPad }}>
      <div className="mx-auto max-w-4xl space-y-6">
        {shown.length === 0 && <p className="deck-list-empty paper rounded-lg p-6 text-center">{q ? 'No cards match.' : 'No undated tasks.'}</p>}
        {shown.map((d) => {
          const { icon: Icon } = suitFor(d.name);
          return (
            <section key={d.name} className="deck-list-section rounded-xl bg-card/90 p-4 shadow-[var(--shadow-lift)]">
              <h2 className="mb-3 flex items-center gap-2 border-b border-border pb-2 font-display text-lg">
                <Icon className="h-4 w-4 view-accent" /> {d.name}
                <span className="text-sm text-muted-foreground">{d.cards.length}</span>
              </h2>
              <div className="space-y-2">
                {d.cards.map((c) => c.kind === 'todo' && c.todo ? (
                  <TodoItem key={c.id} todo={c.todo} showDate={false} />
                ) : (
                  <div key={c.id} className="flex items-center gap-3 rounded-lg border p-3">
                    <button type="button" onClick={() => c.nodeId && toggleNodeCheck(c.nodeId)}
                      className="flex h-6 w-6 items-center justify-center rounded border border-border hover:bg-accent" aria-label={`Check habit ${c.title}`}>
                      <Check className="h-4 w-4" />
                    </button>
                    <span className="flex-1 font-medium">{c.title}</span>
                    <span className="flex items-center gap-1 text-sm text-muted-foreground"><Repeat className="h-4 w-4" />{c.times}× this round</span>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
