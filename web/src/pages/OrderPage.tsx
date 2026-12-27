import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useLocation as useRoute, useNavigate, useParams } from 'react-router';
import { BillSummary } from '../components/BillSummary.tsx';
import { Dialog } from '../components/Dialog.tsx';
import { ErrorText, LoadFailed, Loading } from '../components/Feedback.tsx';
import { LiveTrip } from '../components/LiveTrip.tsx';
import { api } from '../lib/api.ts';
import { clock, dayAndTime, isLive, rupees, statusText } from '../lib/format.ts';
import { payWithRazorpay, type Proof } from '../lib/payment.ts';
import type { Order, OrderStatus } from '../lib/types.ts';

const STEPS: OrderStatus[] = ['PLACED', 'PACKING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export function OrderPage() {
  const { orderId } = useParams();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['orders', orderId],
    queryFn: () => api<Order>(`/commerce/orders/${orderId}`),
    // Live updates arrive by socket; polling covers the case where it cannot connect.
    refetchInterval: (q) => (q.state.data && isLive(q.state.data.status) ? 15_000 : false),
  });
  const cancel = useMutation({
    mutationFn: () => api<Order>(`/commerce/orders/${orderId}/cancel`, { method: 'POST' }),
    onSuccess: (o) => queryClient.setQueryData(['orders', orderId], o),
  });

  if (query.isError && !query.data) return <LoadFailed error={query.error} retry={() => void query.refetch()} />;
  if (!query.data) return <Loading />;
  const order = query.data;

  return (
    <div className="mx-auto grid max-w-5xl items-start gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
        <section className="panel space-y-4">
          <div>
            <p className="text-sm text-muted">Order {order.number}</p>
            <div role="status">
              <h1 className="text-2xl font-bold">{statusText[order.status]}</h1>
            </div>
            {['PLACED', 'PACKING', 'READY'].includes(order.status) && (
              <p className="text-muted">Expected by {clock(order.etaAt)}</p>
            )}
            {order.cancelReason && <p className="text-muted">{order.cancelReason}</p>}
          </div>
          {order.status === 'PENDING_PAYMENT' && <Pay order={order} />}
          {order.paymentStatus === 'REFUND_PENDING' && <p>Your refund of {rupees(order.bill.total)} is on its way.</p>}
          {order.paymentStatus === 'REFUNDED' && <p>We have refunded {rupees(order.bill.total)}.</p>}
          {order.status === 'OUT_FOR_DELIVERY' && <LiveTrip order={order} />}
          {order.deliveryCode && order.status !== 'PENDING_PAYMENT' && (
            <div className="flex items-center justify-between gap-4 rounded-xl bg-beet-tint p-4">
              <p className="text-sm">
                <span className="block font-semibold">Delivery code</span>
                Tell the rider only when you have your order.
              </p>
              <p data-testid="delivery-code" className="text-3xl font-extrabold tracking-widest text-beet tabular-nums">
                {order.deliveryCode}
              </p>
            </div>
          )}
          {order.rider && isLive(order.status) && (
            <p>
              {order.rider.name || 'Your rider'} is bringing your order.{' '}
              <a className="font-semibold text-beet underline" href={`tel:${order.rider.phone}`}>
                Call
              </a>
            </p>
          )}
          {STEPS.includes(order.status) && <Timeline order={order} />}
          <ErrorText error={cancel.error} />
          {order.cancellable && (
            <button
              type="button"
              className="btn-quiet"
              disabled={cancel.isPending}
              onClick={() => window.confirm('Cancel this order?') && cancel.mutate()}
            >
              {cancel.isPending ? 'Cancelling…' : 'Cancel order'}
            </button>
          )}
        </section>
      </div>
      <aside className="panel space-y-4">
        <h2 className="text-lg font-bold">Summary</h2>
        <ul className="space-y-2">
          {order.items.map((l) => (
            <li key={l.productId} className="flex justify-between gap-3">
              <span>
                <span className="tabular-nums">{l.quantity} ×</span> {l.name} <span className="text-muted">{l.unit}</span>
              </span>
              <span className="tabular-nums">{rupees(l.price * l.quantity)}</span>
            </li>
          ))}
        </ul>
        <BillSummary bill={order.bill} couponCode={order.couponCode} />
        <p className="text-sm text-muted">
          {order.paymentMethod === 'COD' ? 'Cash on delivery' : order.paymentStatus === 'PENDING' ? 'Online payment' : 'Paid online'} · {dayAndTime(order.createdAt)}
          <br />
          {[order.address.line1, order.address.line2, order.address.landmark].filter(Boolean).join(', ')}
        </p>
      </aside>
    </div>
  );
}

function Timeline({ order }: { order: Order }) {
  const reached = STEPS.indexOf(order.status);
  return (
    <ol className="space-y-3">
      {STEPS.map((step, i) => {
        const at = order.history.find((h) => h.status === step)?.at;
        const done = i <= reached;
        return (
          <li key={step} aria-current={i === reached ? 'step' : undefined} className="flex items-center gap-3">
            <span
              aria-hidden
              className={`grid size-6 place-items-center rounded-full text-xs font-bold ${done ? 'bg-leaf text-white' : 'border border-line'}`}
            >
              {done && '✓'}
            </span>
            <span className={done ? 'font-medium' : 'text-muted'}>{statusText[step]}</span>
            {at && <span className="ml-auto text-sm text-muted tabular-nums">{clock(at)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function Pay({ order }: { order: Order }) {
  const queryClient = useQueryClient();
  const route = useRoute();
  const navigate = useNavigate();
  const [mockOpen, setMockOpen] = useState(false);
  const opened = useRef(false);

  const confirm = useMutation({
    mutationFn: (proof: Proof) => api(`/commerce/orders/${order.id}/payment`, { method: 'POST', body: proof }),
    retry: 3,
    onSuccess: () => {
      setMockOpen(false);
      return queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
  });
  const start = useMutation({
    mutationFn: async () => {
      if (order.checkout?.provider === 'mock') setMockOpen(true);
      else {
        const proof = await payWithRazorpay(order);
        if (proof) confirm.mutate(proof);
      }
    },
  });

  // Coming straight from checkout, open the payment screen once; not again after a reload.
  const payNow = Boolean((route.state as { payNow?: boolean } | null)?.payNow);
  useEffect(() => {
    if (!payNow || opened.current || !order.checkout) return;
    opened.current = true;
    void navigate('.', { replace: true, state: null });
    start.mutate();
  }, [payNow, order.checkout, navigate, start]);

  if (!order.checkout) return <p>We could not start the payment. Cancel this order and try again.</p>;
  return (
    <div className="space-y-3">
      <p>Pay by {clock(order.checkout.dueAt)} to keep your items.</p>
      <ErrorText error={start.error ?? confirm.error} />
      <button type="button" className="btn" disabled={start.isPending || confirm.isPending} onClick={() => start.mutate()}>
        {confirm.isPending ? 'Confirming…' : `Pay ${rupees(order.checkout.amount)}`}
      </button>
      {mockOpen && (
        <Dialog title="Test payment" onClose={() => setMockOpen(false)}>
          <div className="space-y-4 p-5">
            <p>No money moves here. This screen stands in for Razorpay until its keys are set.</p>
            <ErrorText error={confirm.error} />
            <button
              type="button"
              className="btn w-full"
              disabled={confirm.isPending}
              onClick={() => confirm.mutate({ paymentId: `mock_${crypto.randomUUID()}`, signature: 'mock' })}
            >
              Approve {rupees(order.checkout.amount)}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
