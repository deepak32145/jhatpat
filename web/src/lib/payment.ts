import type { Order } from './types.ts';

export interface Proof {
  paymentId: string;
  signature: string;
}
interface RazorpayResult {
  razorpay_payment_id: string;
  razorpay_signature: string;
}
declare global {
  interface Window {
    Razorpay?: new (options: object) => { open(): void };
  }
}

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';

function loadScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error('Razorpay did not load'));
    };
    document.head.append(script);
  });
}

/** Opens Razorpay's payment window. Resolves to null if the customer closes it. */
export async function payWithRazorpay(order: Order): Promise<Proof | null> {
  await loadScript();
  const checkout = order.checkout!;
  return new Promise((resolve) => {
    new window.Razorpay!({
      key: checkout.key,
      order_id: checkout.gatewayOrderId,
      amount: checkout.amount,
      currency: 'INR',
      name: 'Jhatpat',
      description: `Order ${order.number}`,
      prefill: { name: order.customer.name, contact: order.customer.phone },
      theme: { color: '#8f1d4f' },
      timeout: Math.max(Math.floor((Date.parse(checkout.dueAt) - Date.now()) / 1000), 1),
      handler: (r: RazorpayResult) => resolve({ paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}
