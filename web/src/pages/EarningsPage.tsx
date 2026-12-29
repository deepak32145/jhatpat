import { Link } from 'react-router';
import { DeliveryList, EarnedTile, useEarnings } from '../components/Earnings.tsx';
import { EarningsChart } from '../components/EarningsChart.tsx';
import { LoadFailed, Loading } from '../components/Feedback.tsx';
import { PeriodFilter } from '../components/PeriodFilter.tsx';
import { rupees } from '../lib/format.ts';
import { PERIODS, toBars, usePeriod } from '../lib/period.ts';

export default function EarningsPage() {
  const [period, setPeriod] = usePeriod('7');
  const earnings = useEarnings(period);
  if (earnings.isError && !earnings.data) return <LoadFailed error={earnings.error} retry={() => void earnings.refetch()} />;
  if (!earnings.data) return <Loading />;
  const { today, ever, period: sum, days, perDelivery, perKm } = earnings.data;
  const title = period.name === 'custom' ? 'Chosen dates' : PERIODS[period.name];
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Your earnings</h1>
        <Link to="/rider" className="btn-quiet">
          Back to deliveries
        </Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <PeriodFilter value={period} onChange={setPeriod} />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {period.name !== 'today' && period.name !== 'all' && <EarnedTile label={title} total={sum} />}
        <EarnedTile label="Today" total={today} />
        <EarnedTile label="All time" total={ever} />
      </div>
      {sum.deliveries > 0 && period.name !== 'today' && (
        <section className="panel space-y-4">
          <h2 className="text-lg font-bold">Earned, {title.toLowerCase()}</h2>
          <EarningsChart bars={toBars(days, period)} />
        </section>
      )}
      <DeliveryList period={period} />
      <p className="text-sm text-muted">
        You earn {rupees(perDelivery)} per delivery plus {rupees(perKm)} for each km of the trip.
      </p>
    </div>
  );
}
