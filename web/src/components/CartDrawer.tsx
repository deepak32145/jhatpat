import { useNavigate } from 'react-router';
import { useAuth } from '../lib/auth.ts';
import { useCart } from '../lib/cart.ts';
import { rupees } from '../lib/format.ts';
import { useQuote } from '../lib/queries.ts';
import { BillSummary } from './BillSummary.tsx';
import { CartLines, CouponForm, ShortageNotice } from './CartContents.tsx';
import { Dialog } from './Dialog.tsx';
import { LoadFailed, Loading } from './Feedback.tsx';

export function CartDrawer() {
  const setOpen = useCart((s) => s.setOpen);
  const signedIn = useAuth((s) => s.status === 'in');
  const navigate = useNavigate();
  const { data: quote, error, refetch, empty, isPlaceholderData } = useQuote();
  const close = () => setOpen(false);

  return (
    <Dialog side title="Your cart" onClose={close}>
      {empty ? (
        <div className="grid flex-1 place-content-center gap-4 p-6 text-center">
          <p className="text-muted">Your cart is empty.</p>
          <button type="button" className="btn" onClick={close}>
            Start shopping
          </button>
        </div>
      ) : error && !quote ? (
        <LoadFailed error={error} retry={() => void refetch()} />
      ) : !quote ? (
        <Loading />
      ) : (
        <>
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            <ShortageNotice quote={quote} />
            {quote.bill.deliveryFee > 0 && (
              <p className="rounded-xl bg-beet-tint px-3 py-2 text-sm font-medium text-beet">
                Add {rupees(quote.freeDeliveryFrom - quote.bill.itemsTotal)} more for free delivery.
              </p>
            )}
            <section className="panel py-1!">
              <CartLines quote={quote} />
            </section>
            <section className="panel">
              <CouponForm quote={quote} />
            </section>
            <section className="panel">
              <BillSummary bill={quote.bill} couponCode={quote.couponCode} />
            </section>
          </div>
          <footer className="border-t border-line bg-white p-4">
            <button
              type="button"
              className="btn w-full"
              disabled={isPlaceholderData || quote.shortages.length > 0 || quote.lines.length === 0}
              onClick={() => {
                close();
                if (signedIn) void navigate('/checkout');
                else useAuth.getState().askToSignIn(true);
              }}
            >
              {signedIn ? `Checkout · ${rupees(quote.bill.total)}` : 'Sign in to check out'}
            </button>
          </footer>
        </>
      )}
    </Dialog>
  );
}
