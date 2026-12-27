import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useParams } from 'react-router';
import { LoadFailed, Loading } from '../components/Feedback.tsx';
import { Price } from '../components/ProductCard.tsx';
import { ProductPicture } from '../components/ProductPicture.tsx';
import { Stepper } from '../components/Stepper.tsx';
import { api } from '../lib/api.ts';
import { useLocation } from '../lib/location.ts';
import type { Item } from '../lib/types.ts';

export function ProductPage() {
  const store = useLocation((s) => s.store);
  const { productId } = useParams();
  const product = useQuery({
    queryKey: ['product', store?.id, productId],
    queryFn: () => api<Item>(`/commerce/stores/${store!.id}/products/${productId}`),
    enabled: Boolean(store),
  });

  if (!store) return <Navigate to="/" replace />;
  if (product.isError) return <LoadFailed error={product.error} retry={() => void product.refetch()} />;
  if (!product.data) return <Loading />;
  const item = product.data;
  return (
    <article className="panel mx-auto grid max-w-4xl gap-6 md:grid-cols-2 md:gap-10">
      <ProductPicture item={item} className="aspect-square w-full text-[10rem]" />
      <div className="space-y-4 self-center">
        <div>
          <Link to={`/search?q=${encodeURIComponent(item.brand)}`} className="font-semibold text-beet hover:underline">
            {item.brand}
          </Link>
          <h1 className="text-3xl font-bold">{item.name}</h1>
          <p className="text-muted">{item.unit}</p>
        </div>
        <div className="flex items-center gap-6 text-xl">
          <Price price={item.price} mrp={item.mrp} />
          <Stepper id={item.id} name={item.name} available={item.available} />
        </div>
        {item.available > 0 && item.available < 5 && (
          <p className="font-semibold text-alert">Only {item.available} left</p>
        )}
        <p className="text-sm text-muted">Prices include all taxes.</p>
        <p>{item.description}</p>
      </div>
    </article>
  );
}
