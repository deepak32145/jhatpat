import { MAX_PER_ITEM, useCart } from '../lib/cart.ts';

export function Stepper({ id, name, available }: { id: string; name: string; available: number }) {
  const quantity = useCart((s) => s.quantities[id] ?? 0);
  const set = useCart((s) => s.set);
  const limit = Math.min(available, MAX_PER_ITEM);

  if (quantity === 0) {
    return available > 0 ? (
      <button
        type="button"
        onClick={() => set(id, 1)}
        aria-label={`Add ${name}`}
        className="min-h-10 min-w-20 rounded-lg border border-beet font-bold text-beet transition-colors hover:bg-beet-tint"
      >
        Add
      </button>
    ) : (
      <span className="text-sm font-medium text-muted">Sold out</span>
    );
  }
  return (
    <div className="flex min-h-10 min-w-20 items-center justify-between rounded-lg bg-beet font-bold text-white">
      <button type="button" className="h-10 w-8" onClick={() => set(id, quantity - 1)} aria-label={`Remove one ${name}`}>
        −
      </button>
      <span aria-live="polite" className="tabular-nums">
        {quantity}
      </span>
      <button
        type="button"
        className="h-10 w-8 disabled:opacity-40"
        disabled={quantity >= limit}
        onClick={() => set(id, quantity + 1)}
        aria-label={`Add one more ${name}`}
      >
        +
      </button>
    </div>
  );
}
