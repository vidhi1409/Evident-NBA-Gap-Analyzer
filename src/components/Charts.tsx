import { useId } from 'react';
import { cn } from '../lib/utils';

export function ReadinessRing({
  value,
  size = 208,
  stroke = 14,
  dark = false,
  label = 'Evidence readiness',
  sublabel,
  compact = false,
  tone = 'sage-gold',
}: {
  value: number;
  size?: number;
  stroke?: number;
  dark?: boolean;
  label?: string;
  sublabel?: string;
  compact?: boolean;
  tone?: 'sage-gold' | 'olive' | 'gold';
}) {
  const gid = useId().replace(/:/g, '');
  const radius = (size - stroke) / 2 - (compact ? 0 : 6);
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, value));
  const offset = circumference - (clamped / 100) * circumference;
  const gradient =
    tone === 'sage-gold'
      ? [dark ? '#D6DFC6' : '#788B50', '#BA9655']
      : tone === 'gold'
        ? ['#EAD9B8', '#BA9655']
        : ['#8A9D63', '#556B2F'];
  const ticks = 48;
  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${label}: ${clamped}%${sublabel ? `. ${sublabel}` : ''}`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <linearGradient id={`ring-${gid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={gradient[0]} />
            <stop offset="100%" stopColor={gradient[1]} />
          </linearGradient>
        </defs>
        {!compact &&
          Array.from({ length: ticks }).map((_, i) => {
            const angle = (i / ticks) * Math.PI * 2 - Math.PI / 2;
            const outer = size / 2 - 2;
            const inner = outer - (i % 4 === 0 ? 6 : 3.5);
            const active = i / ticks <= clamped / 100;
            return (
              <line
                key={i}
                x1={cx + Math.cos(angle) * inner}
                y1={cy + Math.sin(angle) * inner}
                x2={cx + Math.cos(angle) * outer}
                y2={cy + Math.sin(angle) * outer}
                stroke={dark ? (active ? '#D6DFC6' : 'rgba(253,251,245,0.16)') : active ? '#788B50' : '#DADCCD'}
                strokeWidth={i % 4 === 0 ? 1.6 : 1}
                strokeLinecap="round"
                opacity={active ? 0.8 : 0.55}
              />
            );
          })}
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={dark ? 'rgba(253,251,245,0.12)' : 'rgba(85,107,47,0.10)'}
          strokeWidth={stroke}
        />
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke={`url(#ring-${gid})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${cx} ${cy})`}
          className="ring-progress"
          style={{ ['--ring-start' as string]: `${circumference}px` }}
        />
        {!compact && (
          <circle
            cx={cx}
            cy={cy}
            r={radius - stroke - 5}
            fill="none"
            stroke={dark ? 'rgba(253,251,245,0.07)' : 'rgba(85,107,47,0.08)'}
            strokeWidth="1"
            strokeDasharray="2 5"
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          className={cn(
            'font-display font-extrabold leading-none tracking-[-0.045em] tabular',
            dark ? 'text-ivory' : 'text-olive-900',
          )}
          style={{ fontSize: compact ? Math.round(size * 0.27) : Math.round(size * 0.235) }}
        >
          {clamped}
          <span className="ml-0.5 font-bold" style={{ fontSize: '0.5em' }}>%</span>
        </span>
        {!compact && (
          <>
            <span className={cn('mt-2 max-w-[110px] text-[10px] font-bold uppercase tracking-[0.14em]', dark ? 'text-ivory/55' : 'text-muted')}>
              {label}
            </span>
            {sublabel && <span className={cn('mt-1 max-w-[116px] text-[10.5px] leading-tight', dark ? 'text-ivory/45' : 'text-muted/80')}>{sublabel}</span>}
          </>
        )}
      </div>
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
        'min-w-[150px] rounded-[14px] border px-3.5 py-2.5 text-[12px] shadow-[var(--shadow-float)]',
        dark ? 'border-ivory/15 bg-olive-950 text-ivory' : 'border-stone bg-ivory text-charcoal',
      )}
    >
      {label !== undefined && <p className={cn('mb-1.5 font-display text-[11px] font-bold uppercase tracking-[0.1em]', dark ? 'text-ivory/50' : 'text-muted')}>{label}</p>}
      <div className="space-y-1">
        {payload.map((p, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: p.color ?? '#788B50' }} />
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

export function LegendDots({ items, dark = false }: { items: { label: string; color: string }[]; dark?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {items.map((it) => (
        <span key={it.label} className={cn('inline-flex items-center gap-1.5 text-[11.5px]', dark ? 'text-ivory/65' : 'text-muted')}>
          <span className="h-2 w-2 rounded-[3px]" style={{ background: it.color }} aria-hidden="true" />
          {it.label}
        </span>
      ))}
    </div>
  );
}
