import { durationText } from '../lib/format.ts';
import { distanceText, hasArrived, minutesLeft, type Track } from '../lib/trip.ts';

interface Props {
  track: Track;
  covered: number;
  averageSpeed: number;
  /** Demo rides only; see RiderLocation. */
  elapsed?: number;
  pace?: number;
  /** Follows the minutes, for example 'from the store'. */
  away?: string;
  /** What to say on arrival, which differs for rider and customer. */
  arrivedText: string;
}

export function TripProgress({ track, covered, averageSpeed, elapsed, pace = 1, away = 'away', arrivedText }: Props) {
  const arrived = hasArrived(track, covered);
  const percent = track.total > 0 ? Math.min((covered / track.total) * 100, 100) : 100;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <p data-testid="trip-status" className="text-lg font-bold">
          {arrived ? arrivedText : `${durationText(minutesLeft(track, covered, averageSpeed))} ${away}`}
        </p>
        {!arrived && (
          <p data-testid="distance-left" className="text-muted tabular-nums">
            {distanceText(track.total - covered)} left
          </p>
        )}
      </div>
      <div
        role="progressbar"
        aria-label="Distance covered"
        aria-valuenow={Math.round(percent)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full bg-leaf" style={{ width: `${percent}%` }} />
      </div>
      <p className="text-sm text-muted tabular-nums">
        <span data-testid="distance-covered">{distanceText(covered)}</span> of {distanceText(track.total)} covered
        {elapsed !== undefined && (
          <>
            {' in '}
            <span data-testid="riding-time">{durationText(Math.floor(elapsed / 60))}</span>
          </>
        )}
        {track.approximate && ' · approximate route'}
      </p>
      {pace > 1 && !arrived && (
        <p data-testid="fast-time" className="rounded-xl bg-beet-tint px-3 py-2 text-sm text-beet">
          Demo time is running {pace}× faster: 1 real minute is {pace} minutes on this trip.
        </p>
      )}
    </div>
  );
}
