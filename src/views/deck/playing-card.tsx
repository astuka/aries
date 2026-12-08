// A playing card: parchment face (title, suit emblem, priority/difficulty pips, plays for repeatables)
// and a lattice back in the deck's colour. Flips in 3D.
import type { CSSProperties } from 'react';
import { Repeat, ExternalLink } from 'lucide-react';
import { CARD_W, CARD_H, suitFor, type DeckCard } from './model';

const PRIORITY_PIPS: Record<string, number> = { high: 3, medium: 2, low: 1 };
const DIFF_PIPS: Record<string, number> = { hard: 3, medium: 2, easy: 1 };
const PRIORITY_RANK: Record<string, string> = { high: 'A', medium: 'K', low: 'Q' };

export function suitStyle(deck: string): CSSProperties {
  const s = suitFor(deck);
  return { ['--suit-h' as string]: String(s.hue), ['--suit-s' as string]: `${s.sat}%` } as CSSProperties;
}

function Corner({ card, flipped }: { card: DeckCard; flipped?: boolean }) {
  const { icon: Icon } = suitFor(card.deck);
  const rank = card.repeatable ? '∞' : PRIORITY_RANK[card.priority ?? ''] ?? '·';
  return (
    <div className={`deck-card-corner ${flipped ? 'deck-card-corner--flip' : ''}`}>
      <span className="deck-card-rank font-display">{rank}</span>
      <Icon className="h-3.5 w-3.5" strokeWidth={2.4} />
    </div>
  );
}

export function CardFace({ card }: { card: DeckCard }) {
  const { icon: Icon } = suitFor(card.deck);
  const len = card.title.length;
  const size = len < 22 ? 17 : len < 44 ? 14.5 : len < 80 ? 12.5 : 11;
  const pp = PRIORITY_PIPS[card.priority ?? ''] ?? 0;
  const dp = DIFF_PIPS[card.difficulty ?? ''] ?? 0;
  return (
    <div className="deck-card-face" style={suitStyle(card.deck)}>
      <Corner card={card} />
      <Corner card={card} flipped />
      <Icon className="deck-card-watermark" strokeWidth={1.2} aria-hidden />
      <div className="deck-card-title" style={{ fontSize: size }} title={card.title}>{card.title}</div>
      <div className="deck-card-foot">
        {card.repeatable ? (
          <span className="deck-card-plays" title={card.kind === 'habit' ? 'Times this round' : 'Times played'}>
            <Repeat className="h-3 w-3" /> {card.times}×
          </span>
        ) : (
          <span className="deck-card-pips" title={`Priority ${card.priority ?? 'unset'}`}>
            {[0, 1, 2].map((i) => <i key={i} className={i < pp ? 'on' : ''} />)}
          </span>
        )}
        <span className="deck-card-diff" title={`Difficulty ${card.difficulty ?? 'unset'}`}>
          {[0, 1, 2].map((i) => <b key={i} className={i < dp ? 'on' : ''} />)}
        </span>
      </div>
      <div className="deck-card-deckname">
        {card.deck}{card.url ? <ExternalLink className="ml-1 inline h-2.5 w-2.5" /> : null}
      </div>
    </div>
  );
}

export function CardBack({ deck }: { deck: string }) {
  const { icon: Icon } = suitFor(deck);
  return (
    <div className="deck-card-back" style={suitStyle(deck)}>
      <div className="deck-card-back-inner">
        <span className="deck-card-back-medal"><Icon className="h-6 w-6" strokeWidth={2} /></span>
      </div>
    </div>
  );
}

/** Two-sided card. `faceUp` drives a 3D flip; `width` scales the whole card (fonts included). */
export function PlayingCard({ card, faceUp = true, scale = 1, className = '' }: { card: DeckCard; faceUp?: boolean; scale?: number; className?: string }) {
  return (
    <div className={`deck-card ${className}`} style={{ width: CARD_W, height: CARD_H, transform: scale !== 1 ? `scale(${scale})` : undefined }}>
      <div className="deck-card-inner" style={{ transform: `rotateY(${faceUp ? 0 : 180}deg)` }}>
        <div className="deck-card-side"><CardFace card={card} /></div>
        <div className="deck-card-side deck-card-side--back"><CardBack deck={card.deck} /></div>
      </div>
    </div>
  );
}
