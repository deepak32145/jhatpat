import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AddressForm } from '../components/AddressForm.tsx';
import { BillSummary } from '../components/BillSummary.tsx';
import { CartLines, CouponForm, ShortageNotice } from '../components/CartContents.tsx';
import { ErrorText, LoadFailed, Loading } from '../components/Feedback.tsx';
import { ApiError, api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.ts';
import { useCart } from '../lib/cart.ts';
import { rupees } from '../lib/format.ts';
import { useLocation } from '../lib/location.ts';
import { useQuote } from '../lib/queries.ts';
import type { Address, Order, PaymentMethod } from '../lib/types.ts';

const KEY = 'jp_checkout';

/**
 * The same checkout must carry the same key, even after a lost reply and a page reload; otherwise trying
 * again could order twice. A changed cart is a new checkout.
 */
function keyFor(body: unknown): string {
  const content = JSON.stringify(body);
  const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { content: string; key: string } | null;
  if (saved?.content === content) return saved.key;
  const key = crypto.randomUUID();
  sessionStorage.setItem(KEY, JSON.stringify({ content, key }));
  return key;
}

export function CheckoutPage() {
  const user = useAuth((s) => s.user)!;
  const { choose, store } = useLocation();
  // The store that was replaced, because it does not deliver to the chosen address.
  const [replaced, setReplaced] = useState<string | null>(null);
  const clearCart = useCart((s) => s.clear);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [address, setAddress] = useState<Address | null>(null);
  const [adding, setAdding] = useState(user.addresses.length === 0);
  const [method, setMethod] = useState<PaymentMethod>('ONLINE');
  const quote = useQuote();

  const deliverTo = useMutation({
    mutationFn: async (a: Address) => {
      const before = useLocation.getState().store;
      await choose({ label: a.label, lat: a.lat, lng: a.lng });
      return before && before.id !== useLocation.getState().store?.id ? before.name : null;
    },
    onSuccess: (before, a) => {
      setReplaced(before);
      setAddress(a);
      setAdding(false);
    },
  });

  const place = useMutation({
    mutationFn: () => {
      const { label, line1, line2, landmark, lat, lng } = address!;
      const body = {
        cart: quote.cart,
        address: { label, line1, line2, landmark, lat, lng },
        paymentMethod: method,
        expectedTotal: quote.data!.bill.total,
      };
      return api<Order>('/commerce/orders', { method: 'POST', body, headers: { 'idempotency-key': keyFor(body) } });
    },
    onSuccess: async (order) => {
      sessionStorage.removeItem(KEY);
      await navigate(`/orders/${order.id}`, { replace: true, state: { payNow: order.status === 'PENDING_PAYMENT' } });
      clearCart();
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) void quote.refetch();
      if (e instanceof ApiError && e.code === 'KEY_REUSED') sessionStorage.removeItem(KEY);
    },
  });

  if (quote.empty && !place.isSuccess) {
    return (
      <div className="panel mx-auto max-w-md space-y-4 text-center">
        <p>Your cart is empty.</p>
        <Link to="/" className="btn">Start shopping</Link>
      </div>
    );
  }
  if (quote.isError && !quote.data) return <LoadFailed error={quote.error} retry={() => void quote.refetch()} />;
  if (!quote.data) return <Loading />;

  const couponRefused = Boolean(quote.cart.couponCode) && !quote.data.couponCode;
  const blocked =
    quote.isPlaceholderData || quote.data.shortages.length > 0 || quote.data.lines.length === 0 || couponRefused;
  return (
    <div className="mx-auto grid max-w-5xl items-start gap-4 lg:grid-cols-[1fr_22rem]">
      <h1 className="text-2xl font-bold lg:col-span-2">Checkout</h1>
      <div className="space-y-4">
        <section className="panel space-y-3">
          <h2 className="text-lg font-bold">Deliver to</h2>
          {adding ? (
            <AddressForm onSaved={(a) => deliverTo.mutate(a)} onCancel={user.addresses.length ? () => setAdding(false) : undefined} />
          ) : (
            <>
              {user.addresses.map((a) => (
                <label
                  key={a.id}
                  className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-checked:border-beet has-checked:bg-beet-tint"
                >
                  <input
                    type="radio"
                    name="address"
                    className="mt-1 size-4 accent-beet"
                    checked={address?.id === a.id}
                    disabled={deliverTo.isPending}
                    onChange={() => deliverTo.mutate(a)}
                  />
                  <span>
                    <span className="block font-semibold">{a.label}</span>
                    <span className="text-sm text-muted">
                      {[a.line1, a.line2, a.landmark].filter(Boolean).join(', ')}
                    </span>
                  </span>
                </label>
              ))}
              <button type="button" className="btn-quiet" onClick={() => setAdding(true)}>
                Add a new address
              </button>
            </>
          )}
          <ErrorText error={deliverTo.error} />
        </section>

        <section className="panel flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">From {store?.name} store</h2>
            {replaced && (
              <p role="status" className="text-sm text-muted">
                {replaced} does not deliver to this address, so we chose the nearest store that does.
              </p>
            )}
          </div>
          <Link to="/stores" state={{ back: '/checkout' }} className="btn-quiet">
            Change store
          </Link>
        </section>

        <fieldset className="panel space-y-3">
          <legend className="sr-only">Payment</legend>
          <h2 className="text-lg font-bold">Pay with</h2>
          {(
            [
              ['ONLINE', 'UPI, card or net banking', 'Pay now'],
              ['COD', 'Cash on delivery', 'Pay the rider at your door'],
            ] as const
          ).map(([value, title, detail]) => (
            <label
              key={value}
              className="flex cursor-pointer items-center gap-3 rounded-xl border border-line p-3 has-checked:border-beet has-checked:bg-beet-tint"
            >
              <input
                type="radio"
                name="method"
                className="size-4 accent-beet"
                checked={method === value}
                onChange={() => setMethod(value)}
              />
              <span>
                <span className="block font-semibold">{title}</span>
                <span className="text-sm text-muted">{detail}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <section className="panel">
          <h2 className="text-lg font-bold">Items</h2>
          <CartLines quote={quote.data} />
        </section>
      </div>

      <aside className="panel space-y-4 lg:sticky lg:top-28">
        <ShortageNotice quote={quote.data} />
        <CouponForm quote={quote.data} />
        <BillSummary bill={quote.data.bill} couponCode={quote.data.couponCode} />
        <ErrorText error={place.error} />
        <button
          type="button"
          className="btn w-full"
          disabled={!address || adding || blocked || place.isPending || place.isSuccess}
          onClick={() => place.mutate()}
        >
          {place.isPending ? 'Placing order…' : `Place order · ${rupees(quote.data.bill.total)}`}
        </button>
        {!address && !adding && <p className="text-center text-sm text-muted">Choose a delivery address first.</p>}
      </aside>
    </div>
  );
}
