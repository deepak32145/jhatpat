import type { Address, Item, Line, Order, OrderStatus, Quote, RiderBoard, Role, Store, StoreNear, User } from '../lib/types.ts';

const store = (id: string, name: string, lat: number, lng: number): Store => ({
  id, name, area: `${name} area`, city: 'New Delhi', lat, lng, radiusMeters: null,
});
export const STORES = [store('saket', 'Saket', 28.5245, 77.2167), store('dwarka', 'Dwarka', 28.5921, 77.046)];
export const near = (over: Partial<StoreNear>[] = []): StoreNear[] =>
  STORES.map((s, i) => ({ store: s, meters: 900 + i * 14_000, etaMinutes: 8 + i * 60, serves: true, itemsInStock: 40 - i, ...over[i] }));

export const CATEGORIES = [
  { id: 'dairy', name: 'Dairy', emoji: '🥛' },
  { id: 'fruits', name: 'Fruits', emoji: '🍎' },
];
const item = (id: string, name: string, price: number, mrp: number, available: number): Item => ({
  id, name, price, mrp, available, brand: 'Doodhwala', categoryId: 'dairy', unit: '500 ml', description: `${name}, fresh.`, emoji: '🥛', imageUrl: null,
});
export const ITEMS = [
  item('milk', 'Toned Milk', 2800, 2800, 10),
  { ...item('butter', 'Salted Butter', 5000, 6250, 3), imageUrl: 'https://example.com/butter.png' },
  item('cheese', 'Cheese Slices', 12_900, 15_000, 0),
];

export const HOME: Address = {
  id: 'a1', label: 'Home', line1: 'B-12', line2: 'West Patel Nagar', landmark: 'Metro', lat: 28.6519, lng: 77.1629,
};
export const user = (role: Role = 'CUSTOMER', over: Partial<User> = {}): User => ({
  id: `u-${role}`, phone: '+919876543210', name: 'Asha', role, addresses: [HOME], ...over,
});

const lineOf = (id: string, quantity: number): Line => {
  const { name, unit, emoji, imageUrl, price, mrp } = ITEMS.find((i) => i.id === id)!;
  return { productId: id, name, unit, emoji, imageUrl, price, mrp, quantity };
};
export function quote(items: { productId: string; quantity: number }[], couponCode: string | null = null): Quote {
  const lines = items.map((i) => lineOf(i.productId, i.quantity));
  const sum = (of: 'price' | 'mrp') => lines.reduce((n, l) => n + l[of] * l.quantity, 0);
  const good = couponCode === 'WELCOME50';
  const discount = good ? 5000 : 0;
  const deliveryFee = sum('price') >= 19_900 ? 0 : 2500;
  return {
    lines,
    shortages: [],
    bill: { mrpTotal: sum('mrp'), itemsTotal: sum('price'), discount, deliveryFee, handlingFee: 400, total: sum('price') - discount + deliveryFee + 400 },
    couponCode: good ? couponCode : null,
    couponMessage: couponCode ? (good ? 'Coupon applied.' : 'This coupon does not exist.') : null,
    freeDeliveryFrom: 19_900,
  };
}

const at = (minute: number) => new Date(Date.UTC(2026, 11, 28, 10, minute)).toISOString();
const PATH: OrderStatus[] = ['PLACED', 'PACKING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED'];

/** An order that came to its status in the usual way. */
export function order(status: OrderStatus, over: Partial<Order> = {}): Order {
  const { lines, bill } = quote([{ productId: 'milk', quantity: 2 }]);
  const passed = PATH.includes(status) ? PATH.slice(0, PATH.indexOf(status) + 1) : [status];
  return {
    id: 'o1', number: 'JPTEST22', status, history: passed.map((s, i) => ({ status: s, at: at(i) })), items: lines, bill, couponCode: null,
    address: HOME, store: STORES[0]!, customer: { name: 'Asha', phone: '+919876543210' }, rider: null, tripStart: null, pickup: null,
    paymentMethod: 'COD', paymentStatus: 'PENDING', checkout: null, deliveryCode: '1234', createdAt: at(0), etaAt: at(20),
    cancellable: false, cancelReason: null, ...over,
  };
}
/** What an order has once a rider is on it. */
export const withRider = (progress: { startedAt?: string; arrivedAt?: string } = {}): Partial<Order> => ({
  rider: { name: 'Ravi', phone: '+919999900002' },
  pickup: { acceptedAt: at(1), startedAt: null, arrivedAt: null, ...progress },
  tripStart: progress.startedAt ? { lat: 28.52, lng: 77.21 } : null,
});
export const board = (over: Partial<RiderBoard> = {}): RiderBoard => ({ active: null, offers: [], cancelled: null, demoRide: true, ...over });

/** Straight north, 1112 m, with one turn on the way. */
export const ROUTE = {
  points: [{ lat: 28.52, lng: 77.21 }, { lat: 28.525, lng: 77.21 }, { lat: 28.53, lng: 77.21 }],
  steps: [{ at: 0, text: 'Head out' }, { at: 556, text: 'Turn left' }],
  approximate: false,
};
