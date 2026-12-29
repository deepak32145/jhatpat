import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { LoadFailed, Loading } from '../components/Feedback.tsx';
import { ProductGrid } from '../components/ProductCard.tsx';
import { api } from '../lib/api.ts';
import { useLocation } from '../lib/location.ts';
import { useCategories } from '../lib/queries.ts';
import type { Item } from '../lib/types.ts';

export function HomePage() {
  const store = useLocation((s) => s.store);
  const setDialogOpen = useLocation((s) => s.setDialogOpen);
  const categories = useCategories();
  const home = useQuery({
    queryKey: ['home', store?.id],
    queryFn: () => api<{ categoryId: string; items: Item[] }[]>(`/commerce/stores/${store!.id}/home`),
    enabled: Boolean(store),
  });

  if (!store) {
    return (
      <section className="mx-auto max-w-xl py-16 text-center">
        <p aria-hidden className="text-7xl">🛵</p>
        <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-balance">Groceries from a store near you, in minutes</h1>
        <p className="mt-3 text-lg text-muted">Tell us where you are to see what is in stock.</p>
        <button type="button" className="btn mt-6" onClick={() => setDialogOpen(true)}>
          Choose location
        </button>
        <p className="mt-4">
          <Link to="/stores" className="font-semibold text-beet underline">
            See all stores on the map
          </Link>
        </p>
      </section>
    );
  }
  if (categories.isError || home.isError) {
    return (
      <LoadFailed
        error={categories.error ?? home.error}
        retry={() => {
          void categories.refetch();
          void home.refetch();
        }}
      />
    );
  }
  if (!categories.data || !home.data) return <Loading />;

  const nameOf = (id: string) => categories.data.find((c) => c.id === id)?.name ?? id;
  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{store.name} store</h1>
        <Link to="/stores" className="btn-quiet">
          Change store
        </Link>
      </div>
      <nav aria-label="Categories">
        <ul className="grid grid-cols-4 gap-3 lg:grid-cols-8">
          {categories.data.map((c) => (
            <li key={c.id}>
              <Link to={`/category/${c.id}`} className="block rounded-2xl p-1 text-center hover:text-beet sm:p-2">
                <span aria-hidden className="grid aspect-square place-items-center rounded-2xl bg-beet-tint text-4xl sm:text-5xl">
                  {c.emoji}
                </span>
                <span className="mt-2 block text-xs font-semibold leading-tight text-balance sm:text-sm">{c.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {home.data.map((section) => (
        <section key={section.categoryId}>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-xl font-bold">{nameOf(section.categoryId)}</h2>
            <Link
              to={`/category/${section.categoryId}`}
              className="font-semibold text-beet hover:underline"
              aria-label={`See all ${nameOf(section.categoryId)}`}
            >
              See all
            </Link>
          </div>
          <ProductGrid items={section.items.slice(0, 5)} />
        </section>
      ))}
    </div>
  );
}
