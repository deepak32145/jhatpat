export type Role = 'CUSTOMER' | 'RIDER' | 'ADMIN';

export interface AddressInput {
  label: string;
  line1: string;
  line2: string;
  landmark: string;
  lat: number;
  lng: number;
}
export interface Address extends AddressInput {
  id: string;
}
export interface User {
  id: string;
  phone: string;
  name: string;
  role: Role;
  addresses: Address[];
}
export interface Store {
  id: string;
  name: string;
  area: string;
  city: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}
export interface Category {
  id: string;
  name: string;
  emoji: string;
}
export interface Item {
  id: string;
  name: string;
  brand: string;
  categoryId: string;
  unit: string;
  description: string;
  emoji: string;
  imageUrl: string | null;
  price: number;
  mrp: number;
  available: number;
}
export type StockItem = Omit<Item, 'price' | 'mrp'> & {
  price: number | null;
  mrp: number | null;
  active: boolean;
};

export interface Line {
  productId: string;
  name: string;
  unit: string;
  emoji: string;
  imageUrl: string | null;
  price: number;
  mrp: number;
  quantity: number;
}
export interface Bill {
  mrpTotal: number;
  itemsTotal: number;
  discount: number;
  deliveryFee: number;
  handlingFee: number;
  total: number;
}
export interface Quote {
  lines: Line[];
  shortages: { productId: string; available: number }[];
  bill: Bill;
  couponCode: string | null;
  couponMessage: string | null;
  freeDeliveryFrom: number;
}
export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PLACED'
  | 'PACKING'
  | 'READY'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';
export type PaymentMethod = 'COD' | 'ONLINE';
export interface Checkout {
  provider: 'mock' | 'razorpay';
  key: string;
  gatewayOrderId: string;
  amount: number;
  dueAt: string;
}
export interface Order {
  id: string;
  number: string;
  status: OrderStatus;
  history: { status: OrderStatus; at: string }[];
  items: Line[];
  bill: Bill;
  couponCode: string | null;
  address: AddressInput;
  store: { id: string; name: string; lat: number; lng: number };
  customer: { name: string; phone: string };
  rider: { name: string; phone: string } | null;
  paymentMethod: PaymentMethod;
  paymentStatus: 'PENDING' | 'PAID' | 'REFUND_PENDING' | 'REFUNDED';
  checkout: Checkout | null;
  deliveryCode: string | null;
  createdAt: string;
  etaAt: string;
  cancellable: boolean;
  cancelReason: string | null;
}
export interface Offer {
  id: string;
  number: string;
  storeName: string;
  area: string;
  itemCount: number;
  total: number;
  paymentMethod: PaymentMethod;
}
