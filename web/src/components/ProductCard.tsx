import { Link } from 'react-router';
import { percentOff, rupees } from '../lib/format.ts';
import type { Item } from '../lib/types.ts';
import { ProductPicture } from './ProductPicture.tsx';
import { Stepper } from './Stepper.tsx';

export function ProductCard({ item }: { item: Item }) {
  const off = percentOff(item.price, item.mrp);
  return (
    <article className="flex flex-col rounded-2xl bg-white p-3">
      <Link to={`/product/${item.id}`} className="group flex-1">
        <ProductPicture item={item} className={`aspect-square w-full text-6xl ${item.available ? '' : 'opacity-40'}`} />
        <h3 className="mt-3 line-clamp-2 font-semibold leading-snug group-hover:text-beet">{item.name}</h3>
        <p className="text-sm text-muted">{item.unit}</p>
      </Link>
      <div className="mt-3 flex items-end justify-between gap-2">
        <Price price={item.price} mrp={item.mrp} />
        <Stepper id={item.id} name={item.name} available={item.available} />
      </div>
      {off >= 5 && <p className="mt-2 text-sm font-semibold text-leaf">{off}% off</p>}
    </article>
  );
}

export function Price({ price, mrp }: { price: number; mrp: number }) {
  return (
    <p className="leading-tight tabular-nums">
      <span className="font-bold">{rupees(price)}</span>
      {mrp > price && (
        <>
          <span className="sr-only">, was</span> <s className="block text-sm text-muted">{rupees(mrp)}</s>
        </>
      )}
    </p>
  );
}

export function ProductGrid({ items }: { items: Item[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {items.map((item) => (
        <ProductCard key={item.id} item={item} />
      ))}
    </div>
  );
}
