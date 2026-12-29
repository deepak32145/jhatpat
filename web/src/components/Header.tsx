import type { ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../lib/auth.ts';
import { cartCount, useCart } from '../lib/cart.ts';
import { durationText } from '../lib/format.ts';
import { useLocation } from '../lib/location.ts';
import { useBoard } from '../lib/queries.ts';

export function Header() {
  const { place, store, etaMinutes, setDialogOpen } = useLocation();
  const count = useCart(cartCount);
  const setCartOpen = useCart((s) => s.setOpen);
  const user = useAuth((s) => s.user);
  const askToSignIn = useAuth((s) => s.askToSignIn);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const waiting = useBoard(user?.role === 'RIDER').data?.offers.length ?? 0;

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 md:gap-x-4 py-3 md:flex-nowrap">
        <Link to="/" className="text-2xl font-extrabold tracking-tight text-beet">
          jhatpat
        </Link>
        <button
          type="button"
          onClick={() => setDialogOpen(true)}
          // On a phone, the work link of riders and staff needs this room.
          className={`min-h-11 min-w-0 flex-1 text-left leading-tight md:flex-none ${user && user.role !== 'CUSTOMER' ? 'max-md:hidden' : ''}`}
        >
          <span className="block font-bold">{store ? `In ${durationText(etaMinutes)}` : 'Choose location'}</span>
          <span className="block truncate text-sm text-muted">{place ? `${place.label} ▾` : 'See what is near you'}</span>
        </button>
        {store && (!user || user.role === 'CUSTOMER') && (
          <Link to="/stores" className="hidden min-h-11 max-w-44 flex-col justify-center leading-tight hover:text-beet md:flex">
            <span className="block text-sm text-muted">Store</span>
            <span className="block truncate font-bold">{store.name} ▾</span>
          </Link>
        )}
        <form
          role="search"
          className="order-last w-full md:order-none md:mx-4 md:flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            const q = String(new FormData(e.currentTarget).get('q')).trim();
            if (q) void navigate(`/search?q=${encodeURIComponent(q)}`);
          }}
        >
          <input
            key={params.get('q')}
            name="q"
            type="search"
            maxLength={80}
            defaultValue={params.get('q') ?? ''}
            aria-label="Search products"
            placeholder="Search for milk, atta, chips…"
            className="field bg-ground!"
          />
        </form>
        <nav className="ml-auto flex items-center gap-1 md:ml-0">
          {user?.role === 'ADMIN' && <NavItem to="/admin">Active orders</NavItem>}
          {user?.role === 'RIDER' && (
            <NavItem to="/rider">
              Deliveries{' '}
              {waiting > 0 && (
                <span className="ml-1.5 rounded-full bg-beet px-2 text-sm text-white tabular-nums">
                  {waiting} <span className="sr-only">waiting</span>
                </span>
              )}
            </NavItem>
          )}
          {/* On a phone, orders are one tap away on the account page. */}
          {user?.role === 'CUSTOMER' && <NavItem to="/orders" className="max-md:hidden">Orders</NavItem>}
          {user ? (
            <NavItem to="/account">Account</NavItem>
          ) : (
            <button type="button" className="min-h-11 px-2 font-semibold hover:text-beet" onClick={() => askToSignIn(true)}>
              Sign in
            </button>
          )}
          <button type="button" className="btn ml-1 px-4!" onClick={() => setCartOpen(true)}>
            Cart{count > 0 && <span className="tabular-nums">· {count}</span>}
          </button>
        </nav>
      </div>
    </header>
  );
}

function NavItem({ to, children, className = '' }: { to: string; children: ReactNode; className?: string }) {
  return (
    <Link to={to} className={`flex min-h-11 items-center px-2 font-semibold hover:text-beet ${className}`}>
      {children}
    </Link>
  );
}
