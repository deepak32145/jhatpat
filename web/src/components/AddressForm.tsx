import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.ts';
import { useLocation } from '../lib/location.ts';
import type { Address } from '../lib/types.ts';
import { ErrorText } from './Feedback.tsx';
import { PlacePicker, type Picked } from './PlacePicker.tsx';

export function AddressForm({ onSaved, onCancel }: { onSaved(a: Address): void; onCancel?: () => void }) {
  const place = useLocation((s) => s.place);
  const [pin, setPin] = useState<Picked>({ lat: place?.lat ?? 28.443, lng: place?.lng ?? 77.0667 });

  const save = useMutation({
    mutationFn: async (form: FormData) => {
      const text = (name: string) => String(form.get(name)).trim();
      // Refuses a pin nobody delivers to before the address is saved.
      await api(`/commerce/stores/nearest?lat=${pin.lat}&lng=${pin.lng}`);
      const created = await api<Address>('/identity/me/addresses', {
        method: 'POST',
        body: { label: text('label'), line1: text('line1'), line2: text('line2'), landmark: text('landmark'), lat: pin.lat, lng: pin.lng },
      });
      const user = useAuth.getState().user;
      if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
      useAuth.getState().setUser({ ...user, addresses: [...user.addresses, created] });
      return created;
    },
    onSuccess: onSaved,
  });

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(new FormData(e.currentTarget));
      }}
    >
      <p className="text-sm text-muted">Find your area, then tap the map to place the pin at your door.</p>
      <PlacePicker
        mapLabel="Map for choosing the delivery point"
        value={pin}
        onChange={setPin}
        pin={{ icon: '📍', label: 'Delivery point' }}
      />
      <fieldset className="flex gap-4">
        <legend className="mb-1 font-medium">Save as</legend>
        {['Home', 'Work', 'Other'].map((l, i) => (
          <label key={l} className="flex min-h-9 items-center gap-2">
            <input type="radio" name="label" value={l} defaultChecked={i === 0} className="size-4 accent-beet" />
            {l}
          </label>
        ))}
      </fieldset>
      <Text name="line1" label="Flat, house or building" maxLength={120} required />
      <Text name="line2" label="Street, sector or area" maxLength={160} required />
      <Text name="landmark" label="Landmark (optional)" maxLength={120} />
      <ErrorText error={save.error} />
      <div className="flex gap-2">
        <button className="btn flex-1" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save address'}
        </button>
        {onCancel && (
          <button type="button" className="btn-quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function Text({ label, ...input }: { label: string; name: string; maxLength: number; required?: boolean }) {
  return (
    <label className="block space-y-1">
      <span className="font-medium">{label}</span>
      <input className="field" {...input} />
    </label>
  );
}
