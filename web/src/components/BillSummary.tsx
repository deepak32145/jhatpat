import type { ReactNode } from 'react';
import { rupees } from '../lib/format.ts';
import type { Bill } from '../lib/types.ts';

export function BillSummary({ bill, couponCode }: { bill: Bill; couponCode: string | null }) {
  const saved = bill.mrpTotal - bill.itemsTotal + bill.discount;
  return (
    <div className="space-y-2">
      <dl className="space-y-2 tabular-nums">
        <Row label="Items">{rupees(bill.itemsTotal)}</Row>
        {bill.discount > 0 && (
          <Row label={`Coupon ${couponCode ?? ''}`}>
            <span className="text-leaf">−{rupees(bill.discount)}</span>
          </Row>
        )}
        <Row label="Delivery">{bill.deliveryFee ? rupees(bill.deliveryFee) : <span className="text-leaf">Free</span>}</Row>
        <Row label="Handling">{rupees(bill.handlingFee)}</Row>
        <div className="flex justify-between border-t border-line pt-2 text-lg font-bold">
          <dt>Total</dt>
          <dd data-testid="total">{rupees(bill.total)}</dd>
        </div>
      </dl>
      {saved > 0 && (
        <p className="rounded-lg bg-leaf-tint px-3 py-2 text-sm font-semibold text-leaf">You save {rupees(saved)}</p>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between">
      <dt className="text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
