import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { AddressForm } from '../components/AddressForm.tsx';
import { ErrorText, LoadFailed, Loading } from '../components/Feedback.tsx';
import { api, refresh } from '../lib/api.ts';
import { useAuth } from '../lib/auth.ts';
import { dayAndTime, rupees, statusText } from '../lib/format.ts';
import type { Order } from '../lib/types.ts';

export function AccountPage() {
  const user = useAuth((s) => s.user)!;
  const { signedOut, setUser } = useAuth.getState();
  const [adding, setAdding] = useState(false);
  const orders = useInfiniteQuery({
    queryKey: ['orders'],
    queryFn: ({ pageParam }) => api<Order[]>(`/commerce/orders?page=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last, _all, page) => (last.length === 20 ? page + 1 : undefined),
  });
  const rename = useMutation({
    mutationFn: async (name: string) => {
      await api('/identity/me', { method: 'PATCH', body: { name } });
      // The name travels inside the access token, so orders need a new one.
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/identity/me/addresses/${id}`, { method: 'DELETE' }),
    onSuccess: (_r, id) => setUser({ ...user, addresses: user.addresses.filter((a) => a.id !== id) }),
  });
  const logout = useMutation({
    mutationFn: () => api('/identity/auth/logout', { method: 'POST' }),
    onSuccess: signedOut,
  });

  return (
    <div className="mx-auto grid max-w-5xl items-start gap-4 lg:grid-cols-[1fr_22rem]">
      <section className="space-y-3">
        <h1 className="text-2xl font-bold">Your orders</h1>
        {orders.isError ? (
          <LoadFailed error={orders.error} retry={() => void orders.refetch()} />
        ) : orders.isPending ? (
          <Loading />
        ) : orders.data.pages[0]!.length === 0 ? (
          <p className="panel text-muted">You have not ordered anything yet.</p>
        ) : (
          orders.data.pages.flat().map((o) => (
            <Link key={o.id} to={`/orders/${o.id}`} className="panel flex justify-between gap-4 hover:text-beet">
              <span className="min-w-0">
                <span className="block font-bold">{statusText[o.status]}</span>
                <span className="block truncate text-sm text-muted">{o.items.map((l) => l.name).join(', ')}</span>
                <span className="block text-sm text-muted">{dayAndTime(o.createdAt)}</span>
              </span>
              <span className="font-bold tabular-nums">{rupees(o.bill.total)}</span>
            </Link>
          ))
        )}
        {orders.hasNextPage && (
          <button type="button" className="btn-quiet" onClick={() => void orders.fetchNextPage()}>
            Show older orders
          </button>
        )}
      </section>
      <div className="space-y-4">
        <form
          className="panel space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            rename.mutate(String(new FormData(e.currentTarget).get('name')).trim());
          }}
        >
          <h2 className="text-lg font-bold">Profile</h2>
          <p className="text-muted">{user.phone}</p>
          <label className="block space-y-1">
            <span className="font-medium">Name</span>
            <input name="name" className="field" autoComplete="name" required maxLength={60} defaultValue={user.name} />
          </label>
          <ErrorText error={rename.error ?? logout.error} />
          <div className="flex items-center gap-2">
            <button className="btn" disabled={rename.isPending}>
              Save
            </button>
            <button type="button" className="btn-quiet" disabled={logout.isPending} onClick={() => logout.mutate()}>
              Sign out
            </button>
            {rename.isSuccess && <span role="status" className="text-sm text-leaf">Saved</span>}
          </div>
        </form>
        <section className="panel space-y-3">
          <h2 className="text-lg font-bold">Addresses</h2>
          {user.addresses.map((a) => (
            <div key={a.id} className="flex items-start justify-between gap-3">
              <p>
                <span className="block font-semibold">{a.label}</span>
                <span className="text-sm text-muted">
                  {a.line1}, {a.line2}
                </span>
              </p>
              <button
                type="button"
                className="min-h-9 text-sm font-semibold text-alert"
                aria-label={`Delete ${a.label} address, ${a.line1}`}
                disabled={remove.isPending}
                onClick={() => window.confirm('Delete this address?') && remove.mutate(a.id)}
              >
                Delete
              </button>
            </div>
          ))}
          <ErrorText error={remove.error} />
          {adding ? (
            <AddressForm onSaved={() => setAdding(false)} onCancel={() => setAdding(false)} />
          ) : (
            <button type="button" className="btn-quiet" onClick={() => setAdding(true)}>
              Add address
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
