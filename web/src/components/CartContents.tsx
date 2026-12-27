import { useState } from 'react';
import { useCart } from '../lib/cart.ts';
import { rupees } from '../lib/format.ts';
import type { Quote } from '../lib/types.ts';
import { ProductPicture } from './ProductPicture.tsx';
import { Stepper } from './Stepper.tsx';

export function CartLines({ quote }: { quote: Quote }) {
  const quantities = useCart((s) => s.quantities);
  const short = new Map(quote.shortages.map((s) => [s.productId, s.available]));
  return (
    <ul className="divide-y divide-line">
      {quote.lines
        .filter((l) => quantities[l.productId])
        .map((l) => (
          <li key={l.productId} className="flex items-center gap-3 py-3">
            <ProductPicture item={l} className="size-14 text-3xl" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{l.name}</p>
              <p className="text-sm text-muted">
                {l.unit} · {rupees(l.price)}
              </p>
            </div>
            <Stepper id={l.productId} name={l.name} available={short.get(l.productId) ?? 99} />
          </li>
        ))}
    </ul>
  );
}

/** Explains missing stock and lets the customer accept what is left with one tap. */
export function ShortageNotice({ quote }: { quote: Quote }) {
  const set = useCart((s) => s.set);
  if (quote.shortages.length === 0) return null;
  const n = quote.shortages.length;
  return (
    <div role="alert" className="space-y-2 rounded-xl bg-alert-tint p-3 text-sm text-alert">
      <p>{n === 1 ? 'One item is' : `${n} items are`} not available in the quantity you chose.</p>
      <button
        type="button"
        className="min-h-9 font-bold underline"
        onClick={() => quote.shortages.forEach((s) => set(s.productId, s.available))}
      >
        Continue with what is available
      </button>
    </div>
  );
}

export function CouponForm({ quote }: { quote: Quote }) {
  const coupon = useCart((s) => s.coupon);
  const setCoupon = useCart((s) => s.setCoupon);
  const [text, setText] = useState(coupon);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        setCoupon(text.trim().toUpperCase());
      }}
    >
      <div className="flex gap-2">
        <input
          aria-label="Coupon code"
          placeholder="Coupon code"
          className="field uppercase placeholder:normal-case"
          maxLength={30}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {coupon ? (
          <button
            type="button"
            className="btn-quiet"
            onClick={() => {
              setText('');
              setCoupon('');
            }}
          >
            Remove
          </button>
        ) : (
          <button className="btn-quiet">Apply</button>
        )}
      </div>
      {coupon && quote.couponMessage && (
        <p role="status" className={`text-sm font-medium ${quote.couponCode ? 'text-leaf' : 'text-alert'}`}>
          {quote.couponMessage}
        </p>
      )}
    </form>
  );
}
