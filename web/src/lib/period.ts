import { useSearchParams } from 'react-router';

export const PERIODS = { today: 'Today', '7': 'Last 7 days', '30': 'Last 30 days', '365': 'Last 12 months', all: 'All time', custom: 'Choose dates' };
export type PeriodName = keyof typeof PERIODS;

/** Days as YYYY-MM-DD, both included. Empty: no limit. */
export interface Period {
  name: PeriodName;
  from: string;
  to: string;
}

/** The date in India, where every store is, whatever the clock of the device says. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function periodOf(name: PeriodName, now = today()): Period {
  if (name === 'all' || name === 'custom') return { name, from: '', to: '' };
  return { name, from: name === 'today' ? now : addDays(now, 1 - Number(name)), to: now };
}

const isDay = (value: string | null): value is string => /^\d{4}-\d\d-\d\d$/.test(value ?? '');

/** Kept in the address, so that going back from an order returns to the same list. */
export function usePeriod(initial: PeriodName) {
  const [params, setParams] = useSearchParams();
  const asked = params.get('period') ?? initial;
  const name = Object.hasOwn(PERIODS, asked) ? (asked as PeriodName) : initial;
  const from = params.get('from');
  const to = params.get('to');
  const period: Period =
    name === 'custom' ? { name, from: isDay(from) ? from : '', to: isDay(to) ? to : '' } : periodOf(name);
  const setPeriod = (next: Period) =>
    setParams(
      (now) => {
        now.set('period', next.name);
        for (const end of ['from', 'to'] as const) {
          if (next.name === 'custom' && next[end]) now.set(end, next[end]);
          else now.delete(end);
        }
        return now;
      },
      { replace: true },
    );
  return [period, setPeriod] as const;
}

/** For the address of an API call. */
export function periodQuery({ from, to }: Period): string {
  return `${from && `&from=${from}`}${to && `&to=${to}`}`;
}

export interface Bar {
  key: string;
  /** Short, for the axis. */
  tick: string;
  /** Long, for the tooltip and the table. */
  label: string;
  deliveries: number;
  meters: number;
  amount: number;
}
type Day = Pick<Bar, 'deliveries' | 'meters' | 'amount'> & { date: string };

const format = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', ...options });

/** One bar per day, or per month when there would be too many, including those without a delivery. */
export function toBars(days: Day[], { from, to }: Period, now = today()): Bar[] {
  const first = from || days[0]?.date;
  if (!first) return [];
  const last = to && to < now ? to : now;
  const byMonth = addDays(first, 31) <= last;
  const bars = new Map<string, Bar>();
  const keyOf = (day: string) => (byMonth ? day.slice(0, 7) : day);
  for (let day = byMonth ? `${first.slice(0, 7)}-01` : first; day <= last; ) {
    bars.set(keyOf(day), {
      key: keyOf(day),
      tick: format(day, byMonth ? { month: 'short' } : { day: 'numeric', month: 'short' }),
      label: format(day, byMonth ? { month: 'long', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' }),
      deliveries: 0,
      meters: 0,
      amount: 0,
    });
    day = byMonth ? `${addDays(day, 31).slice(0, 7)}-01` : addDays(day, 1);
  }
  for (const d of days) {
    const bar = bars.get(keyOf(d.date));
    if (!bar) continue;
    bar.deliveries += d.deliveries;
    bar.meters += d.meters;
    bar.amount += d.amount;
  }
  return [...bars.values()];
}

/** Round steps for the axis: about four, in whole rupees. */
export function axis(highest: number): number[] {
  const rough = Math.max(highest / 4, 100);
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * size).find((n) => n >= rough)!;
  return Array.from({ length: Math.ceil(highest / step) + 1 }, (_, i) => i * step);
}
