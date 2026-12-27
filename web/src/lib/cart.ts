import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const MAX_PER_ITEM = 10;

interface CartState {
  quantities: Record<string, number>;
  coupon: string;
  open: boolean;
  set(productId: string, quantity: number): void;
  setCoupon(code: string): void;
  setOpen(open: boolean): void;
  clear(): void;
}

/** Holds only what was chosen. Names, prices and stock always come from the server's quote. */
export const useCart = create<CartState>()(
  persist(
    (set) => ({
      quantities: {},
      coupon: '',
      open: false,
      set: (productId, quantity) =>
        set((s) => {
          const quantities = { ...s.quantities };
          if (quantity <= 0) delete quantities[productId];
          else quantities[productId] = Math.min(quantity, MAX_PER_ITEM);
          return { quantities };
        }),
      setCoupon: (coupon) => set({ coupon }),
      setOpen: (open) => set({ open }),
      clear: () => set({ quantities: {}, coupon: '' }),
    }),
    { name: 'jp_cart', partialize: ({ quantities, coupon }) => ({ quantities, coupon }) },
  ),
);

export const cartCount = (s: CartState) => Object.values(s.quantities).reduce((a, b) => a + b, 0);
