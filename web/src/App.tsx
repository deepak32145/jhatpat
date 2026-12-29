import { Component, Suspense, lazy, useEffect, type ReactNode } from 'react';
import { Link, Outlet, Route, Routes, useLocation as useRoute } from 'react-router';
import { CartDrawer } from './components/CartDrawer.tsx';
import { Loading } from './components/Feedback.tsx';
import { Header } from './components/Header.tsx';
import { LocationDialog } from './components/LocationDialog.tsx';
import { LoginDialog } from './components/LoginDialog.tsx';
import { refresh } from './lib/api.ts';
import { useAuth } from './lib/auth.ts';
import { useCart } from './lib/cart.ts';
import { useLocation } from './lib/location.ts';
import { useRealtime } from './lib/realtime.ts';
import type { Role } from './lib/types.ts';
import { AccountPage } from './pages/AccountPage.tsx';
import { CheckoutPage } from './pages/CheckoutPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { ListingPage } from './pages/ListingPage.tsx';
import { OrderPage } from './pages/OrderPage.tsx';
import { OrdersPage } from './pages/OrdersPage.tsx';
import { ProductPage } from './pages/ProductPage.tsx';
import { StoresPage } from './pages/StoresPage.tsx';

// Customers never need these, so they are separate downloads.
const RiderPage = lazy(() => import('./pages/RiderPage.tsx'));
const EarningsPage = lazy(() => import('./pages/EarningsPage.tsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.tsx'));

export function App() {
  useRealtime();
  const { pathname } = useRoute();
  useEffect(() => {
    if (useAuth.getState().status === 'loading') void refresh().catch(() => useAuth.setState({ status: 'out' }));
  }, []);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would take for a cleanup function.
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="category/:categoryId" element={<ListingPage />} />
        <Route path="search" element={<ListingPage />} />
        <Route path="stores" element={<StoresPage />} />
        <Route path="product/:productId" element={<ProductPage />} />
        <Route element={<SignedIn />}>
          <Route path="checkout" element={<CheckoutPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="orders/:orderId" element={<OrderPage />} />
          <Route path="account" element={<AccountPage />} />
        </Route>
        <Route element={<SignedIn role="RIDER" />}>
          <Route path="rider" element={<RiderPage />} />
          <Route path="rider/earnings" element={<EarningsPage />} />
        </Route>
        <Route element={<SignedIn role="ADMIN" />}>
          <Route path="admin" element={<AdminPage />} />
        </Route>
        <Route path="*" element={<Message text="This page does not exist." />} />
      </Route>
    </Routes>
  );
}

function Layout() {
  const cartOpen = useCart((s) => s.open);
  const loginOpen = useAuth((s) => s.loginOpen);
  const locationOpen = useLocation((s) => s.dialogOpen);
  const { pathname } = useRoute();
  return (
    <>
      <Header />
      <main className="mx-auto max-w-7xl px-4 py-6">
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<Loading />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      {cartOpen && <CartDrawer />}
      {locationOpen && <LocationDialog />}
      {loginOpen && <LoginDialog />}
    </>
  );
}

/** Only decides what to show. Every service checks the role itself. */
function SignedIn({ role }: { role?: Role }) {
  const { status, user, askToSignIn } = useAuth();
  if (status === 'loading') return <Loading />;
  if (!user) {
    return (
      <div className="panel mx-auto max-w-md space-y-4 text-center">
        <p>Sign in to continue.</p>
        <button type="button" className="btn" onClick={() => askToSignIn(true)}>
          Sign in
        </button>
      </div>
    );
  }
  if (role && user.role !== role) return <Message text="You do not have access to this page." />;
  return <Outlet />;
}

function Message({ text }: { text: string }) {
  return (
    <div className="panel mx-auto max-w-md space-y-4 text-center">
      <p>{text}</p>
      <Link to="/" className="btn">
        Go to the shop
      </Link>
    </div>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="panel mx-auto max-w-md space-y-4 text-center">
        <p>This page ran into a problem.</p>
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
