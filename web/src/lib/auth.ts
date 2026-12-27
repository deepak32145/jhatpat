import { create } from 'zustand';
import type { User } from './types.ts';

const HINT = 'jp_has_session';
const storage = typeof localStorage === 'undefined' ? null : localStorage;

interface AuthState {
  /** 'loading' until the refresh cookie has been tried once. */
  status: 'loading' | 'in' | 'out';
  /** Kept in memory only, out of reach of anything that can read browser storage. */
  token: string | null;
  user: User | null;
  loginOpen: boolean;
  signedIn(token: string, user: User): void;
  signedOut(): void;
  setUser(user: User): void;
  askToSignIn(open: boolean): void;
}

export const useAuth = create<AuthState>()((set) => ({
  // The hint saves first-time visitors a request that could only fail.
  status: storage?.getItem(HINT) ? 'loading' : 'out',
  token: null,
  user: null,
  loginOpen: false,
  signedIn(token, user) {
    storage?.setItem(HINT, '1');
    set({ status: 'in', token, user, loginOpen: false });
  },
  signedOut() {
    storage?.removeItem(HINT);
    set({ status: 'out', token: null, user: null });
  },
  setUser: (user) => set({ user }),
  askToSignIn: (loginOpen) => set({ loginOpen }),
}));
