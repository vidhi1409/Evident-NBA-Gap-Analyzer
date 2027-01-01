import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../lib/i18n';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Clock,
  File,
  FileCheck2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Info,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import type { EvidenceFileType, EvidenceStatus, GapStatus, Priority } from '../types';
import { cn, fileTypeLabel, gapStatusLabel, priorityLabel } from '../lib/utils';

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'gold' | 'danger' | 'dark';

export function Btn({
  variant = 'secondary',
  size,
  icon: Icon,
  iconRight: IconRight,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant;
  size?: 'sm' | 'lg';
  icon?: React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>;
  iconRight?: React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>;
}) {
  return (
    <button
      type="button"
      className={cn('btn', `btn-${variant}`, size === 'sm' && 'btn-sm', size === 'lg' && 'btn-lg', className)}
      {...rest}
    >
      {Icon && <Icon size={size === 'sm' ? 14 : 16} strokeWidth={2.1} aria-hidden="true" />}
      {children}
      {IconRight && <IconRight size={size === 'sm' ? 14 : 16} strokeWidth={2.1} aria-hidden="true" />}
    </button>
  );
}

export function IconBtn({
  label,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn('icon-btn', className)} {...rest}>
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Badges & status                                                     */
/* ------------------------------------------------------------------ */

export type BadgeTone = 'neutral' | 'olive' | 'sage' | 'gold' | 'terra' | 'danger' | 'forest';

export function Badge({
  tone = 'neutral',
  children,
  className,
  dot = false,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span className={cn('chip', `chip-${tone}`, className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function DocStatusBadge({ status, small = false }: { status: EvidenceStatus; small?: boolean }) {
  const map: Record<EvidenceStatus, { tone: BadgeTone; label: string; Icon: typeof CheckCircle2 }> = {
    verified: { tone: 'sage', label: 'Verified', Icon: CheckCircle2 },
    review: { tone: 'gold', label: 'Needs review', Icon: Clock },
    processing: { tone: 'olive', label: 'Processing', Icon: Loader2 },
    rejected: { tone: 'danger', label: 'Rejected', Icon: XCircle },
    archived: { tone: 'neutral', label: 'Archived', Icon: Archive },
    failed: { tone: 'danger', label: 'Failed', Icon: AlertTriangle },
  };
  const { tone, label, Icon } = map[status];
  return (
    <span className={cn('chip', `chip-${tone}`, small && 'px-2 py-0.5 text-[10px]')}>
      <Icon size={12} strokeWidth={2.2} className={status === 'processing' ? 'animate-spin-slow' : undefined} aria-hidden="true" />
      {label}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const tone: Record<Priority, BadgeTone> = { critical: 'danger', high: 'terra', medium: 'gold', low: 'neutral' };
  return (
    <Badge tone={tone[priority]} dot>
      {priorityLabel(priority)}
    </Badge>
  );
}

export function GapStatusBadge({ status }: { status: GapStatus }) {
  const tone: Record<GapStatus, BadgeTone> = { open: 'gold', in_progress: 'olive', resolved: 'sage' };
  return (
    <Badge tone={tone[status]} dot>
      {gapStatusLabel(status)}
    </Badge>
  );
}

/* ------------------------------------------------------------------ */
/* Form primitives                                                     */
/* ------------------------------------------------------------------ */

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="field-label" htmlFor={htmlFor}>
        {label}
        {required && <span className="ml-0.5 text-terracotta" aria-hidden="true">*</span>}
      </label>
      {children}
      {error ? (
        <p className="field-error" role="alert">
          <AlertCircle size={13} className="mt-[1px] shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : hint ? (
        <p className="field-hint">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn('input', className)} {...rest} />;
}

export function SelectInput({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn('select', className)} {...rest}>
      {children}
    </select>
  );
}

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn('textarea', className)} {...rest} />;
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  label = 'Search',
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn('relative', className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <svg
        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="input h-10 pl-10"
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Segmented control / Tabs                                            */
/* ------------------------------------------------------------------ */

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; count?: number }[];
  label: string;
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn('inline-flex flex-wrap items-center gap-1 rounded-panel border border-stone/70 bg-linen/70 p-1', className)}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-control font-display font-bold transition-all duration-200',
              size === 'sm' ? 'px-2.5 py-1.5 text-[11.5px]' : 'px-3.5 py-2 text-[12.5px]',
              active ? 'bg-ivory text-olive-900 shadow-[0_3px_10px_-4px_rgba(48,56,44,0.28)]' : 'text-muted hover:text-charcoal',
            )}
          >
            {o.label}
            {typeof o.count === 'number' && (
              <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] tabular', active ? 'bg-olive-100 text-olive-900' : 'bg-stone/60 text-muted')}>
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal & Drawer                                                      */
/* ------------------------------------------------------------------ */

function useOverlay(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the latest callback without restarting the focus effect on every render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && ref.current) {
        const nodes = ref.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => {
      const root = ref.current;
      if (!root) return;
      // Prefer the intended field over the header close button.
      const preferred =
        root.querySelector<HTMLElement>('[data-autofocus]') ??
        root.querySelector<HTMLElement>(
          'input:not([type="hidden"]):not([disabled]):not([readonly]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"]',
        ) ??
        root.querySelector<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
      preferred?.focus({ preventScroll: false });
    }, 40);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      clearTimeout(t);
      previous?.focus?.();
    };
  }, [open]);
  return ref;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const ref = useOverlay(open, onClose);
  const titleId = useId();
  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-6" role="presentation">
      <div className="absolute inset-0 bg-olive-950/55 backdrop-blur-[3px] animate-fade-in" onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'relative z-10 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[24px] border border-ivory/50 bg-ivory shadow-[var(--shadow-float)] animate-scale-in sm:rounded-panel',
          width,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-stone/60 px-5 py-4 sm:px-6 sm:py-5">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-[18px] font-extrabold tracking-[-0.025em] text-charcoal">
              {title}
            </h2>
            {description && <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{description}</p>}
          </div>
          <button type="button" className="icon-btn -mr-1 -mt-1" aria-label="Close dialog" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone/60 bg-linen/35 px-5 py-4 sm:px-6">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({
  open,
  onClose,
  title,
  eyebrow,
  children,
  footer,
  width = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  const ref = useOverlay(open, onClose);
  const titleId = useId();
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[85]" role="presentation">
      <div className="absolute inset-0 bg-olive-950/45 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      <aside
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'absolute right-0 top-0 flex h-full w-full flex-col border-l border-stone/70 bg-ivory shadow-[var(--shadow-float)] animate-slide-in',
          width,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-stone/60 bg-cream/60 px-5 py-5 sm:px-6">
          <div className="min-w-0">
            {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
            <h2 id={titleId} className="font-display text-[20px] font-extrabold leading-snug tracking-[-0.025em] text-charcoal">
              {title}
            </h2>
          </div>
          <button type="button" className="icon-btn -mr-1 shrink-0" aria-label="Close panel" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone/60 bg-linen/35 px-5 py-4 sm:px-6">{footer}</div>}
      </aside>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  children?: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>
            {cancelLabel}
          </Btn>
          <Btn
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Btn>
        </>
      }
    >
      {children}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Progress, tooltip, empty states                                     */
/* ------------------------------------------------------------------ */

export function ProgressBar({
  value,
  tone = 'olive',
  className,
  height = 'h-2',
  label,
}: {
  value: number;
  tone?: 'olive' | 'gold' | 'sage' | 'terra' | 'danger' | 'forest';
  className?: string;
  height?: string;
  label?: string;
}) {
  const colors: Record<string, string> = {
    olive: 'bg-olive-600',
    gold: 'bg-gold',
    sage: 'bg-[#8FA66B]',
    terra: 'bg-terracotta',
    danger: 'bg-burgundy',
    forest: 'bg-forest',
  };
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      className={cn('w-full overflow-hidden rounded-full bg-stone/55', height, className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      aria-label={label ?? `${Math.round(v)} percent`}
    >
      <div className={cn('h-full rounded-full transition-[width] duration-700 ease-out', colors[tone])} style={{ width: `${v}%` }} />
    </div>
  );
}

export function Tooltip({ text, children, className, align = 'center' }: { text: string; children: ReactNode; className?: string; align?: 'center' | 'end' }) {
  return (
    <span className={cn('group/tt relative inline-flex', className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          'pointer-events-none absolute bottom-full z-50 mb-2 w-max rounded-control bg-olive-950 px-2.5 py-1.5 text-center text-[11px] font-medium leading-snug text-ivory opacity-0 shadow-lg transition-opacity duration-150 group-hover/tt:opacity-100 group-focus-within/tt:opacity-100',
          align === 'end' ? 'tooltip-end' : 'tooltip-center',
        )}
      >
        {text}
      </span>
    </span>
  );
}

export function EmptyState({
  icon: Icon = Info,
  title,
  description,
  action,
  tone = 'olive',
  compact = false,
}: {
  icon?: React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>;
  title: string;
  description: string;
  action?: ReactNode;
  tone?: 'olive' | 'gold' | 'danger';
  compact?: boolean;
}) {
  const tones = {
    olive: 'bg-olive-50 text-olive-700 ring-olive-100',
    gold: 'bg-gold-light/45 text-gold-dark ring-gold-light/70',
    danger: 'bg-burgundy/10 text-burgundy ring-burgundy/15',
  };
  return (
    <div className={cn('flex flex-col items-center justify-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14')}>
      <div className={cn('mb-4 flex h-13 w-13 items-center justify-center rounded-2xl ring-8', tones[tone])} style={{ width: 52, height: 52 }}>
        <Icon size={23} strokeWidth={1.8} aria-hidden="true" />
      </div>
      <h3 className="font-display text-[16px] font-extrabold tracking-[-0.02em] text-charcoal">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted">{description}</p>
      {action && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Callout({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: 'info' | 'success' | 'warning' | 'danger' | 'gold';
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const cfg = {
    info: { wrap: 'border-olive-100 bg-olive-50/70 text-olive-900', Icon: Info },
    success: { wrap: 'border-sage bg-sage/35 text-forest', Icon: CheckCircle2 },
    warning: { wrap: 'border-gold-light bg-gold-light/35 text-[#6d5324]', Icon: AlertTriangle },
    danger: { wrap: 'border-burgundy/20 bg-burgundy/[0.07] text-wine', Icon: AlertCircle },
    gold: { wrap: 'border-gold/30 bg-gold-light/25 text-[#6d5324]', Icon: Info },
  }[tone];
  return (
    <div className={cn('flex items-start gap-3 rounded-panel border px-3.5 py-3', cfg.wrap, className)}>
      <cfg.Icon size={16} className="mt-[2px] shrink-0" strokeWidth={2} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-[12.5px] leading-relaxed">
        {title && <p className="font-display text-[12.5px] font-bold">{title}</p>}
        <div className={title ? 'mt-0.5 opacity-90' : ''}>{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Avatar({
  initials,
  accent = '#556B2F',
  size = 34,
  className,
  title,
}: {
  initials: string;
  accent?: string;
  size?: number;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      aria-hidden={title ? undefined : true}
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-display font-bold text-ivory ring-2 ring-ivory/70', className)}
      style={{ width: size, height: size, background: accent, fontSize: Math.round(size * 0.34) }}
    >
      {initials}
    </span>
  );
}

export function FileTypeIcon({ type, size = 'md' }: { type: EvidenceFileType; size?: 'sm' | 'md' | 'lg' }) {
  const config = {
    pdf: { Icon: FileText, cls: 'bg-[#B76B51]/12 text-[#9b543e]' },
    xlsx: { Icon: FileSpreadsheet, cls: 'bg-forest/10 text-forest' },
    csv: { Icon: FileSpreadsheet, cls: 'bg-forest/10 text-forest' },
    docx: { Icon: FileText, cls: 'bg-[#4f6b9a]/10 text-[#46618f]' },
    image: { Icon: FileImage, cls: 'bg-gold-light/60 text-gold-dark' },
  }[type] ?? { Icon: File, cls: 'bg-linen text-muted' };
  const dims = { sm: 'h-8 w-8 rounded-control', md: 'h-10 w-10 rounded-control', lg: 'h-14 w-14 rounded-panel' }[size];
  const iconSize = { sm: 15, md: 18, lg: 24 }[size];
  return (
    <span className={cn('relative inline-flex shrink-0 items-center justify-center', dims, config.cls)} title={fileTypeLabel(type)}>
      <config.Icon size={iconSize} strokeWidth={1.9} aria-hidden="true" />
    </span>
  );
}

export function LoadingBlock({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 px-6 py-12 text-center', className)} role="status" aria-live="polite">
      <Loader2 size={24} className="animate-spin-slow text-olive-600" aria-hidden="true" />
      <p className="text-[12.5px] font-medium text-muted">{label}</p>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} aria-hidden="true" />;
}

export function InfoRow({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-4 border-b border-stone/50 py-2.5 last:border-b-0', className)}>
      <dt className="shrink-0 text-[12px] text-muted">{label}</dt>
      <dd className="min-w-0 text-right text-[12.5px] font-medium text-charcoal">{children}</dd>
    </div>
  );
}

export function StepDots({ current, total, className }: { current: number; total: number; className?: string }) {
  return (
    <div className={cn('flex items-center gap-1.5', className)} aria-hidden="true">
      {Array.from({ length: total }).map((_, i) => (
        <span
          key={i}
          className={cn(
            'h-1.5 rounded-full transition-all',
            i < current ? 'w-5 bg-olive-600' : i === current ? 'w-7 bg-gold' : 'w-5 bg-stone',
          )}
        />
      ))}
    </div>
  );
}

export function CheckItem({ checked, children }: { checked: boolean; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <span
        className={cn(
          'mt-[1px] flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full',
          checked ? 'bg-forest text-ivory' : 'border border-stone bg-linen text-transparent',
        )}
        aria-hidden="true"
      >
        <Check size={11} strokeWidth={3} />
      </span>
      <span className={cn('text-[12.5px] leading-snug', checked ? 'text-charcoal' : 'text-muted')}>{children}</span>
    </div>
  );
}

export function FileCheckBadge({ label = 'File checked' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-forest">
      <FileCheck2 size={14} aria-hidden="true" /> {label}
    </span>
  );
}

export function PageHead({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  const { t } = useI18n();
  const translatedDescription = typeof description === 'string' ? t(description) : description;
  return (
    <div className="page-header">
      <div className="min-w-0 max-w-3xl">
        <p className="eyebrow">{t(eyebrow)}</p>
        <h1 className="page-title mt-1">{t(title)}</h1>
        {translatedDescription && <p className="mt-1.5 max-w-[72ch] text-[13.5px] leading-relaxed text-muted">{translatedDescription}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
