import { PERIODS, periodOf, today, type Period, type PeriodName } from '../lib/period.ts';

export function PeriodFilter({ value, onChange }: { value: Period; onChange(period: Period): void }) {
  const now = today();
  const pick = (name: PeriodName) => {
    // Choosing dates starts from the ones that are shown.
    onChange(name === 'custom' ? { ...value, name, to: value.to || now } : periodOf(name));
  };
  return (
    <>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Period</span>
        <select className="field" value={value.name} onChange={(e) => pick(e.target.value as PeriodName)}>
          {Object.entries(PERIODS).map(([name, label]) => (
            <option key={name} value={name}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {value.name === 'custom' && (
        <>
          <Day label="From" value={value.from} max={value.to || now} onChange={(from) => onChange({ ...value, from })} />
          <Day label="To" value={value.to} min={value.from} max={now} onChange={(to) => onChange({ ...value, to })} />
        </>
      )}
    </>
  );
}

function Day(props: { label: string; value: string; min?: string; max?: string; onChange(day: string): void }) {
  const { label, value, min, max, onChange } = props;
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      <input
        type="date"
        className="field"
        value={value}
        min={min}
        max={max}
        // A year that is still being typed passes through impossible dates.
        onChange={(e) => (e.target.value === '' || e.target.validity.valid) && onChange(e.target.value)}
      />
    </label>
  );
}
