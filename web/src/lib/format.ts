import type { OrderStatus } from './types.ts';

const whole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 });

export const rupees = (paise: number) => (paise % 100 === 0 ? whole : exact).format(paise / 100);
export const percentOff = (price: number, mrp: number) => Math.floor(((mrp - price) / mrp) * 100);
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const dayAndTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const statusText: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'Waiting for payment',
  PLACED: 'Order placed',
  PACKING: 'Packing your items',
  READY: 'Packed, waiting for a rider',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};
export const isLive = (s: OrderStatus) => s !== 'DELIVERED' && s !== 'CANCELLED';
