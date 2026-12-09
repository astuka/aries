// Deck view ("deckwork" on a tabletop): every undated, open task is a card in a deck per context, plus
// repeatable Fun cards and skill-tree habits. Dated tasks live on the Schedule.
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, LayoutGrid, List, Search, PenLine, Dices, X } from 'lucide-react';
import { useTodos } from '@/hooks/use-todos';
import { useUser } from '@/hooks/use-user';
import { useSkillTree } from '@/hooks/use-skill-tree';
import { navigate } from '@/lib/app-nav';
import { buildDecks, buildPiles, suitFor, type DeckCard } from './model';
import { useDeckConfig } from './deck-config';
import { Table, type TableHandle } from './table';
import { ListMode } from './list-mode';
import { AddCard } from './add-card';
import { useMedia, PHONE_QUERY } from './use-media';
import './deck.css';

const MODE_KEY = 'aries.deck.mode';

export function DeckView() {
  const { todos, isLoading } = useTodos();
  const { user, contexts } = useUser();
  const { nodes, resetCount } = useSkillTree();
  const [mode, setMode] = useState<'table' | 'list'>(() => (localStorage.getItem(MODE_KEY) === 'list' ? 'list' : 'table'));
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [writing, setWriting] = useState<{ deck?: string } | null>(null);
  const tableRef = useRef<TableHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const phone = useMedia(PHONE_QUERY);
  // On a phone the search field lives in its own row that a button opens (no '/' key on a touch screen).
  const [searchRow, setSearchRow] = useState(false);
  const showSearch = !phone || searchRow;

  useEffect(() => { localStorage.setItem(MODE_KEY, mode); }, [mode]);

  const habits = useMemo(() => Object.values(nodes).filter((n) => n.type === 'habit' && n.status !== 'complete'), [nodes]);
  const decks = useMemo(() => buildDecks(todos, contexts, user.generalContextOrder ?? 0, habits, resetCount),
    [todos, contexts, user.generalContextOrder, habits, resetCount]);
  const { config } = useDeckConfig();
  const piles = useMemo(() => buildPiles(decks, config), [decks, config]);
  const listDecks = useMemo(() => piles.map((p) => ({ name: p.label, cards: p.cards })).filter((d) => d.cards.length), [piles]);
  const datedOpen = useMemo(() => todos.filter((t) => t.dueDate && !t.completed).length, [todos]);
  const cardCount = decks.reduce((n, d) => n + d.cards.length, 0);

  const matches: DeckCard[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return decks.flatMap((d) => d.cards).filter((c) => `${c.title} ${c.description ?? ''} ${c.deck}`.toLowerCase().includes(q)).slice(0, 12);
  }, [decks, query]);
  const highlight = useMemo(() => (query.trim() ? new Set(matches.map((m) => m.id)) : null), [matches, query]);

  // Keyboard: D draw, R roll, / search, N new card, L list/table, Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (e.key === 'Escape') { setSearchOpen(false); setSearchRow(false); if (typing) el!.blur(); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || writing) return;
      const k = e.key.toLowerCase();
      if (e.key === '/') { e.preventDefault(); setSearchRow(true); setSearchOpen(true); setTimeout(() => searchRef.current?.focus(), 0); }
      else if (k === 'd' && mode === 'table') { e.preventDefault(); tableRef.current?.draw(); }
      else if (k === 'r' && mode === 'table') { e.preventDefault(); tableRef.current?.rollAll(); }
      else if (k === 'n') { e.preventDefault(); setWriting({ deck: tableRef.current?.focusDeck() }); }
      else if (k === 'l') { e.preventDefault(); setMode((m) => (m === 'table' ? 'list' : 'table')); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, writing]);

  const pick = (c: DeckCard) => {
    setSearchOpen(false);
    if (phone) setSearchRow(false);
    if (mode === 'table') tableRef.current?.pull(c.id);
  };

  return (
    <div data-view="deck" className="deck-root relative h-full w-full overflow-clip">
      {mode === 'table' ? (
        <Table key={`aries.deck.v1.${user.id || 'anon'}`} ref={tableRef} piles={piles} storageKey={`aries.deck.v1.${user.id || 'anon'}`}
          ready={!isLoading} highlight={highlight} onAddCard={() => setWriting({ deck: tableRef.current?.focusDeck() })} />
      ) : (
        <div className="deck-felt absolute inset-0"><ListMode decks={listDecks} query={query} topPad={phone && searchRow ? 124 : 80} /></div>
      )}

      {/* Top rail */}
      <div className={`deck-topbar ${phone ? 'is-phone' : ''}`}>
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="font-display text-2xl text-[hsl(var(--paper))]">Deck</h1>
          <span className="deck-topbar-count text-sm text-[hsl(var(--paper)/0.65)]">
            {cardCount}<span className="deck-count-long"> card{cardCount === 1 ? '' : 's'} · undated tasks &amp; fun</span>
          </span>
        </div>

        {showSearch && (
          <div className={`deck-search ${phone ? 'is-row' : ''}`}>
            <Search className="h-4 w-4 shrink-0 opacity-70" />
            <input ref={searchRef} value={query} placeholder={phone ? 'Search cards' : 'Search cards  ( / )'} aria-label="Search cards"
              type="search" enterKeyHint="go" autoFocus={phone}
              onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
              onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { pick(matches[0]); (e.target as HTMLInputElement).blur(); } }} />
            {query && <button type="button" className="deck-search-clear text-xs opacity-70 hover:opacity-100" onClick={() => setQuery('')}>clear</button>}
            {phone && (
              <button type="button" className="deck-search-close" aria-label="Close search" onClick={() => { setSearchRow(false); setSearchOpen(false); }}>
                <X className="h-4 w-4" />
              </button>
            )}
            {searchOpen && query.trim() && mode === 'table' && (
              <div className="deck-search-results paper">
                {matches.length === 0 && <p className="px-3 py-2 text-sm opacity-70">No cards match.</p>}
                {matches.map((c) => {
                  const S = suitFor(c.deck);
                  return (
                    <button key={c.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
                      <S.icon className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{c.title}</span><small>{c.deck}</small>
                    </button>
                  );
                })}
                {matches.length > 0 && <p className="px-3 pb-1.5 pt-1 text-[11px] opacity-60">{phone ? 'Tap one to pull it into your hand' : 'Enter pulls the first into your hand'}</p>}
              </div>
            )}
          </div>
        )}

        <div className="flex shrink-0 items-center gap-2">
          {phone && (
            <button type="button" className={`deck-topbtn ${searchRow ? 'on' : ''}`} aria-label="Search cards" title="Search cards"
              onClick={() => { setSearchRow((v) => !v); setSearchOpen(true); }}>
              <Search className="h-4 w-4" />
            </button>
          )}
          {mode === 'table' && !phone && (
            <button type="button" className="deck-topbtn" onClick={() => tableRef.current?.rollAll()} title="Roll the dice (R)" aria-label="Roll the dice"><Dices className="h-4 w-4" /></button>
          )}
          <button type="button" className="deck-topbtn" onClick={() => setWriting({ deck: tableRef.current?.focusDeck() })} title="Write a new card (N)" aria-label="Write a new card">
            <PenLine className="h-4 w-4" /><span className="hidden lg:inline">New card</span>
          </button>
          <div className="deck-mode" role="group" aria-label="View mode">
            <button type="button" className={mode === 'table' ? 'on' : ''} onClick={() => setMode('table')} title="Table (L)" aria-label="Table"><LayoutGrid className="h-4 w-4" /><span className="hidden lg:inline">Table</span></button>
            <button type="button" className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')} title="List (L)" aria-label="List"><List className="h-4 w-4" /><span className="hidden lg:inline">List</span></button>
          </div>
          <button type="button" className="deck-schedule-link" onClick={() => navigate('schedule')} title="Dated tasks live on the Schedule" aria-label={`${datedOpen} dated tasks: open the Schedule`}>
            <CalendarDays className="h-4 w-4" /> {datedOpen}<span className="deck-schedule-long"> dated → Schedule</span>
          </button>
        </div>
      </div>

      {writing && (
        <AddCard
          deckNames={decks.map((d) => d.name)}
          initialDeck={writing.deck}
          onClose={() => setWriting(null)}
          onCreated={(id) => {
            setWriting(null);
            if (mode === 'table') setTimeout(() => tableRef.current?.pull(id), 60);
          }}
        />
      )}
    </div>
  );
}
