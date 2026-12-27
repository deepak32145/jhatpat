import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { ErrorText, LoadFailed, Loading } from '../components/Feedback.tsx';
import { api } from '../lib/api.ts';
import { useCategories } from '../lib/queries.ts';
import type { StockItem } from '../lib/types.ts';

export function Inventory({ storeId }: { storeId: string }) {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<StockItem | 'new' | null>(null);
  const list = useQuery({
    queryKey: ['inventory', storeId, search],
    queryFn: () => api<StockItem[]>(`/commerce/admin/stores/${storeId}/inventory?q=${encodeURIComponent(search)}`),
    placeholderData: (old) => old,
  });

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <input
          type="search"
          aria-label="Search stock"
          placeholder="Search stock"
          className="field max-w-sm"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button type="button" className="btn whitespace-nowrap" onClick={() => setEditing('new')}>
          Add product
        </button>
      </div>
      {list.isError && !list.data ? (
        <LoadFailed error={list.error} retry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-2xl text-left">
            <thead className="text-sm text-muted">
              <tr>
                <th className="py-2 font-medium">Product</th>
                <th className="font-medium">Price (₹)</th>
                <th className="font-medium">MRP (₹)</th>
                <th className="font-medium">In stock</th>
                <th className="font-medium">Add or remove</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.data.map((item) => (
                <Row key={item.id} item={item} storeId={storeId} onEdit={() => setEditing(item)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <ProductDialog item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

const toRupees = (paise: number | null) => (paise === null ? '' : String(paise / 100));

function Row({ item, storeId, onEdit }: { item: StockItem; storeId: string; onEdit(): void }) {
  const queryClient = useQueryClient();
  const [price, setPrice] = useState(toRupees(item.price));
  const [mrp, setMrp] = useState(toRupees(item.mrp));
  const [delta, setDelta] = useState('');
  const save = useMutation({
    mutationFn: () =>
      api(`/commerce/admin/stores/${storeId}/inventory/${item.id}`, {
        method: 'PATCH',
        body: { price: Math.round(Number(price) * 100), mrp: Math.round(Number(mrp) * 100), stockDelta: Number(delta) },
      }),
    onSuccess: () => {
      setDelta('');
      return queryClient.invalidateQueries({ queryKey: ['inventory', storeId] });
    },
  });
  const changed = price !== toRupees(item.price) || mrp !== toRupees(item.mrp) || Number(delta) !== 0;
  const cell = 'field w-24! tabular-nums';
  return (
    <tr>
      <td className="py-2 pr-3">
        <span className="font-semibold">
          <span aria-hidden>{item.emoji}</span> {item.name}
        </span>
        <span className="block text-sm text-muted">
          {item.brand}, {item.unit}
          {!item.active && <b className="text-alert"> · Hidden</b>}
        </span>
        <ErrorText error={save.error} />
      </td>
      <td>
        <input aria-label={`Price of ${item.name}`} type="number" min="0.01" step="0.01" className={cell} value={price} onChange={(e) => setPrice(e.target.value)} />
      </td>
      <td>
        <input aria-label={`MRP of ${item.name}`} type="number" min="0.01" step="0.01" className={cell} value={mrp} onChange={(e) => setMrp(e.target.value)} />
      </td>
      <td className={`tabular-nums ${item.available < 10 ? 'font-bold text-alert' : ''}`}>{item.price === null ? 'Not sold here' : item.available}</td>
      <td>
        <input aria-label={`Change stock of ${item.name}`} type="number" step="1" placeholder="+0" className={cell} value={delta} onChange={(e) => setDelta(e.target.value)} />
      </td>
      <td className="space-x-2 text-right whitespace-nowrap">
        <button type="button" className="btn-quiet" disabled={!changed || !price || !mrp || save.isPending} onClick={() => save.mutate()}>
          Save
        </button>
        <button type="button" className="min-h-11 px-2 font-semibold text-beet" aria-label={`Edit ${item.name}`} onClick={onEdit}>
          Edit
        </button>
      </td>
    </tr>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function ProductDialog({ item, onClose }: { item: StockItem | null; onClose(): void }) {
  const queryClient = useQueryClient();
  const categories = useCategories();
  const save = useMutation({
    mutationFn: (form: FormData) => {
      const text = (name: string) => String(form.get(name) ?? '').trim();
      const id = item?.id ?? slug(`${text('brand')} ${text('name')} ${text('unit')}`);
      return api(`/commerce/admin/products/${id}`, {
        method: 'PUT',
        body: {
          name: text('name'),
          brand: text('brand'),
          categoryId: text('categoryId'),
          unit: text('unit'),
          description: text('description'),
          emoji: text('emoji'),
          imageUrl: text('imageUrl') || null,
          active: form.get('active') === 'on',
        },
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['inventory'] });
      onClose();
    },
  });
  return (
    <Dialog title={item ? 'Edit product' : 'Add product'} onClose={onClose}>
      <form
        className="grid grid-cols-2 gap-3 overflow-y-auto p-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(new FormData(e.currentTarget));
        }}
      >
        <Field label="Name" name="name" value={item?.name} maxLength={120} required wide />
        <Field label="Brand" name="brand" value={item?.brand} maxLength={60} />
        <Field label="Pack size" name="unit" value={item?.unit} maxLength={30} required />
        <label className="space-y-1">
          <span className="font-medium">Category</span>
          <select name="categoryId" className="field" defaultValue={item?.categoryId} key={categories.data?.length}>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <Field label="Emoji (if no picture)" name="emoji" value={item?.emoji} maxLength={8} />
        <Field label="Picture address (https)" name="imageUrl" value={item?.imageUrl ?? ''} maxLength={500} type="url" wide />
        <Field label="Description" name="description" value={item?.description} maxLength={1000} wide />
        <label className="col-span-2 flex min-h-11 items-center gap-2">
          <input type="checkbox" name="active" defaultChecked={item?.active ?? true} className="size-4 accent-beet" />
          On sale (untick to hide it from every store)
        </label>
        <div className="col-span-2 space-y-3">
          <ErrorText error={save.error} />
          <button className="btn w-full" disabled={save.isPending}>
            Save product
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function Field(props: { label: string; name: string; value?: string; maxLength: number; required?: boolean; type?: string; wide?: boolean }) {
  const { label, value, wide, ...input } = props;
  return (
    <label className={`space-y-1 ${wide ? 'col-span-2' : ''}`}>
      <span className="font-medium">{label}</span>
      <input className="field" defaultValue={value} {...input} />
    </label>
  );
}
