import { cn } from '../lib/utils';

export const trendColors = {
  readiness: 'var(--color-olive-600)',
  marks: 'var(--color-gold)',
};

export function ReadinessRing({ value, label = 'Evidence readiness', sublabel }: { value: number; label?: string; sublabel?: string }) {
  const size = 154;
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, value));
  const offset = circumference * (1 - clamped / 100);
  const description = [`${label}: ${clamped}%`, sublabel].filter(Boolean).join('. ');

  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" role="img" aria-label={description}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={center} cy={center} r={radius} fill="none" stroke="var(--color-linen)" strokeWidth={stroke} />
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="var(--color-olive-600)"
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${center} ${center})`}
        />
      </svg>
      <span className="pointer-events-none absolute text-[40px] font-semibold leading-none text-charcoal tabular" aria-hidden="true">
        {clamped}<span className="ml-0.5 text-[.55em]">%</span>
      </span>
    </div>
  );
}

export function ChartTooltip({
  active,
  payload,
  label,
  formatter,
  dark = false,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number | string; color?: string; dataKey?: string | number; payload?: Record<string, unknown> }[];
  label?: string | number;
  formatter?: (value: number | string, name?: string, row?: Record<string, unknown>) => string;
  dark?: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      className={cn(
        'min-w-[150px] rounded-control border px-3.5 py-2.5 text-[12px] shadow-[var(--shadow-float)]',
        dark ? 'border-ivory/15 bg-olive-950 text-ivory' : 'border-stone bg-ivory text-charcoal',
      )}
    >
      {label !== undefined && <p className={cn('mb-1.5 text-[12px] font-semibold', dark ? 'text-ivory/80' : 'text-charcoal')}>{label}</p>}
      <div className="space-y-1">
        {payload.map((p, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5">
              <span className="h-[3px] w-3 shrink-0 rounded-xs" style={{ background: p.color ?? trendColors.readiness }} aria-hidden="true" />
              <span className={dark ? 'text-ivory/70' : 'text-muted'}>{p.name}</span>
            </span>
            <span className="font-display font-bold tabular">
              {formatter ? formatter(p.value ?? '', p.name, p.payload) : p.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ChartLegend({ items, dark = false }: { items: { label: string; color: string }[]; dark?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {items.map((it) => (
        <span key={it.label} className={cn('inline-flex items-center gap-1.5 text-[11.5px]', dark ? 'text-ivory/65' : 'text-muted')}>
          <span className="h-[3px] w-3 shrink-0 rounded-xs" style={{ background: it.color }} aria-hidden="true" />
          {it.label}
        </span>
      ))}
    </div>
  );
}
