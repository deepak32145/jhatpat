import { useState } from 'react';
import { rupees } from '../lib/format.ts';
import { axis, type Bar } from '../lib/period.ts';
import { distanceText } from '../lib/trip.ts';

const deliveriesText = (n: number) => `${n} ${n === 1 ? 'delivery' : 'deliveries'}`;

export function EarningsChart({ bars }: { bars: Bar[] }) {
  const [active, setActive] = useState<number | null>(null);
  const steps = axis(Math.max(...bars.map((b) => b.amount)));
  const top = steps.at(-1)!;
  // As many dates as fit without touching.
  const every = Math.ceil(bars.length / 7);
  const shown = active === null ? undefined : bars[active];
  return (
    <figure className="space-y-3">
      <div aria-hidden className="grid grid-cols-[auto_1fr] gap-x-2 text-xs text-muted tabular-nums">
        <div className="relative h-44 w-12">
          {steps.map((s) => (
            <span key={s} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(s / top) * 100}%` }}>
              {rupees(s)}
            </span>
          ))}
        </div>
        <div className="relative h-44" onPointerLeave={() => setActive(null)}>
          {steps.map((s) => (
            <div key={s} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${(s / top) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex">
            {bars.map((b, i) => (
              // The whole column reacts, because a small bar is hard to hit.
              <div
                key={b.key}
                data-testid="bar"
                className="flex flex-1 items-end justify-center px-px"
                onPointerEnter={() => setActive(i)}
                onPointerDown={() => setActive(i)}
              >
                <div
                  className={`w-full max-w-6 rounded-t-sm bg-leaf ${active !== null && active !== i ? 'opacity-40' : ''}`}
                  style={{ height: `${(b.amount / top) * 100}%`, minHeight: b.amount > 0 ? 3 : 0 }}
                />
              </div>
            ))}
          </div>
          {shown && active !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 rounded-lg border border-line bg-white px-3 py-2 whitespace-nowrap text-ink shadow-md"
              style={{
                left: `${((active + 0.5) / bars.length) * 100}%`,
                // Stays inside the chart near both ends.
                transform: `translateX(-${((active + 0.5) / bars.length) * 100}%)`,
              }}
            >
              <p className="text-base font-bold">{rupees(shown.amount)}</p>
              <p>{shown.label}</p>
              <p className="text-muted">
                {deliveriesText(shown.deliveries)} · {distanceText(shown.meters)}
              </p>
            </div>
          )}
        </div>
        <div className="col-start-2 flex pt-1">
          {bars.map((b, i) => (
            <span key={b.key} className="flex w-0 flex-1 justify-center whitespace-nowrap">
              {(bars.length - 1 - i) % every === 0 && b.tick}
            </span>
          ))}
        </div>
      </div>
      <details className="text-sm">
        <summary className="min-h-9 content-center font-semibold hover:text-beet">Show as a table</summary>
        <table className="w-full text-left tabular-nums">
          <thead className="text-muted">
            <tr>
              <th className="py-1 font-medium">When</th>
              <th className="py-1 text-right font-medium">Deliveries</th>
              <th className="py-1 text-right font-medium">Distance</th>
              <th className="py-1 text-right font-medium">Earned</th>
            </tr>
          </thead>
          <tbody>
            {bars
              .filter((b) => b.deliveries > 0)
              .map((b) => (
                <tr key={b.key} className="border-t border-line">
                  <td className="py-1.5">{b.label}</td>
                  <td className="py-1.5 text-right">{b.deliveries}</td>
                  <td className="py-1.5 text-right">{distanceText(b.meters)}</td>
                  <td className="py-1.5 text-right font-semibold">{rupees(b.amount)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
