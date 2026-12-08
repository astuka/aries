// Deck view (placeholder until the redesign lands). Root sets data-view so --view-accent applies.
export function DeckView() {
  return (
    <div data-view="deck" className="workshop-surface flex h-full w-full items-center justify-center">
      <h1 className="font-display text-3xl view-accent">Deck</h1>
    </div>
  );
}
