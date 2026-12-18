import { cn } from '../lib/utils';

export function BrandMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 44 44"
      fill="none"
      role="img"
      aria-label="Evident brand mark"
      className={cn('shrink-0', className)}
    >
      <rect width="44" height="44" rx="13" fill="#FDFBF5" />
      <rect x="9" y="7.5" width="23" height="27" rx="5.5" fill="#556B2F" />
      <path d="M14.5 15.5H26.5" stroke="#FDFBF5" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M14.5 20.5H22.5" stroke="#FDFBF5" strokeWidth="2.4" strokeLinecap="round" opacity="0.82" />
      <path d="M14.5 25.5H19.5" stroke="#FDFBF5" strokeWidth="2.4" strokeLinecap="round" opacity="0.62" />
      <circle cx="30.5" cy="30" r="7" fill="#BA9655" stroke="#FDFBF5" strokeWidth="1.8" />
      <path d="M27.6 30.1L29.5 32L33.5 28" stroke="#232B17" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BrandLockup({
  theme = 'dark',
  compact = false,
  size = 40,
  subtitle = true,
}: {
  theme?: 'light' | 'dark';
  compact?: boolean;
  size?: number;
  subtitle?: boolean;
}) {
  const light = theme === 'dark'; // "dark" means on a dark background
  if (compact) {
    return <BrandMark size={size} />;
  }
  return (
    <div className="flex min-w-0 items-center gap-3">
      <BrandMark size={size} />
      <div className="min-w-0">
        <div className="flex items-baseline gap-1.5">
          <span
            className={cn(
              'font-display text-[21px] font-extrabold leading-none tracking-[-0.04em]',
              light ? 'text-ivory' : 'text-olive-900',
            )}
          >
            Evident
          </span>
          <span className="mb-[1px] h-[5px] w-[5px] rounded-full bg-gold" aria-hidden="true" />
        </div>
        {subtitle && (
          <p
            className={cn(
              'mt-1 whitespace-nowrap text-[9.5px] font-semibold uppercase tracking-[0.17em]',
              light ? 'text-ivory/55' : 'text-muted',
            )}
          >
            NBA Accreditation Intelligence
          </p>
        )}
      </div>
    </div>
  );
}
