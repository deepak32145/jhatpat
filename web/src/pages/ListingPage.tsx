import { useInfiniteQuery } from '@tanstack/react-query';
import { NavLink, Navigate, useParams, useSearchParams } from 'react-router';
import { LoadFailed, Loading } from '../components/Feedback.tsx';
import { ProductGrid } from '../components/ProductCard.tsx';
import { api } from '../lib/api.ts';
import { useLocation } from '../lib/location.ts';
import { useCategories } from '../lib/queries.ts';
import type { Item } from '../lib/types.ts';

/** Serves both a category and the search results. */
export function ListingPage() {
  const store = useLocation((s) => s.store);
  const { categoryId } = useParams();
  const [params] = useSearchParams();
  const q = params.get('q') ?? '';
  const categories = useCategories();
  const list = useInfiniteQuery({
    queryKey: ['products', store?.id, categoryId, q],
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ page: String(pageParam), ...(categoryId ? { category: categoryId } : { q }) });
      return api<{ items: Item[]; hasMore: boolean }>(`/commerce/stores/${store!.id}/products?${query}`);
    },
    initialPageParam: 0,
    getNextPageParam: (last, _all, page) => (last.hasMore ? page + 1 : undefined),
    enabled: Boolean(store),
  });

  if (!store) return <Navigate to="/" replace />;
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const title = categoryId ? categories.data?.find((c) => c.id === categoryId)?.name : `Results for “${q}”`;

  return (
    <div className="gap-6 lg:grid lg:grid-cols-[13rem_1fr]">
      <nav aria-label="Categories" className="-mx-4 mb-4 overflow-x-auto px-4 lg:mx-0 lg:mb-0 lg:px-0">
        <ul className="flex gap-2 lg:flex-col lg:gap-1">
          {categories.data?.map((c) => (
            <li key={c.id}>
              <NavLink
                to={`/category/${c.id}`}
                className={({ isActive }) =>
                  `flex min-h-11 items-center gap-2 rounded-xl px-3 whitespace-nowrap lg:whitespace-normal ${
                    isActive ? 'bg-beet-tint font-bold text-beet' : 'bg-white hover:text-beet lg:bg-transparent'
                  }`
                }
              >
                <span aria-hidden>{c.emoji}</span> {c.name}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <section>
        <h1 className="mb-4 text-2xl font-bold">{title}</h1>
        {list.isError ? (
          <LoadFailed error={list.error} retry={() => void list.refetch()} />
        ) : list.isPending ? (
          <Loading />
        ) : items.length === 0 ? (
          <p className="panel text-muted">Nothing matches here. Try a shorter word, or browse a category.</p>
        ) : (
          <ProductGrid items={items} />
        )}
        {list.hasNextPage && (
          <button
            type="button"
            className="btn-quiet mx-auto mt-6 flex"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
          </button>
        )}
      </section>
    </div>
  );
}
