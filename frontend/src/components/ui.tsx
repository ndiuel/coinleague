import { createPortal } from "react-dom";
import {
  useEffect,
  useMemo,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Minus,
  X,
} from "lucide-react";
import { useTheme } from "../lib/theme";
import { useToast } from "../lib/toast";
import {
  AVATAR_COLORS,
  CATEGORY_THEME,
  cn,
  copyToClipboard,
  countdownLabel,
  countdownParts,
  cxTone,
  initials,
  money,
  num,
  pct,
  shortAddress,
} from "../lib/utils";

/* ------------------------------------------------------------------ Button */
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "outline" | "danger" | "gold" | "dark";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({
  className,
  variant = "primary",
  size = "md",
  loading,
  icon,
  children,
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(
        "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition duration-200 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50",
        size === "sm" && "h-9 px-3 text-[11px]",
        size === "md" && "h-11 px-4 text-[13px]",
        size === "lg" && "h-12 px-5 text-sm",
        variant === "primary" &&
          "bg-action-600 text-[#f7f3e9] shadow-[0_10px_28px_-16px_rgb(36_56_216/0.9)] hover:bg-action-700 dark:bg-electric dark:text-[#171711] dark:shadow-none dark:hover:bg-[#e4ff7a]",
        variant === "secondary" &&
          "border border-line bg-elevated/60 text-ink hover:border-action-500/45 hover:bg-elevated",
        variant === "outline" &&
          "border border-line bg-transparent text-ink hover:border-action-500/55 hover:bg-action-500/5",
        variant === "ghost" && "text-muted hover:bg-elevated/70 hover:text-ink",
        variant === "danger" && "bg-[#c33f22] text-[#fbf8f1] hover:bg-[#a8361c]",
        variant === "gold" && "bg-ochre text-[#241a08] hover:bg-[#c98f26]",
        variant === "dark" && "bg-ink text-app hover:bg-navy-soft dark:bg-[#f5f1e4] dark:text-[#171711] dark:hover:bg-white",
        className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

/* -------------------------------------------------------------------- Card */
export function Card({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("card", className)} {...props}>
      {children}
    </div>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="max-w-2xl">
        {eyebrow ? <p className="eyebrow mb-2">{eyebrow}</p> : null}
        <h2 className="text-2xl font-bold sm:text-3xl">{title}</h2>
        {description ? <p className="mt-2 text-sm leading-relaxed text-muted sm:text-[15px]">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------- Badges */
export function Badge({
  children,
  tone = "neutral",
  className,
  dot,
}: {
  children: ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger" | "info" | "gold" | "violet";
  className?: string;
  dot?: boolean;
}) {
  const tones: Record<string, string> = {
    neutral: "border-line bg-elevated/60 text-muted",
    success: "border-brand-600/30 bg-brand-600/10 text-brand-700 dark:text-brand-300",
    warning: "border-ochre/40 bg-ochre/15 text-[#8a611d] dark:text-ochre",
    danger: "border-coral/35 bg-coral/10 text-[#c33f22] dark:text-[#ff8a6b]",
    info: "border-action-500/30 bg-action-500/8 text-action-700 dark:text-[#bcc4ff]",
    gold: "border-ochre/40 bg-ochre/15 text-[#8a611d] dark:text-ochre",
    violet: "border-plum/30 bg-plum/10 text-plum dark:text-[#c9a7ea]",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
        tones[tone],
        className,
      )}
    >
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

export function CategoryBadge({ category, theme, short }: { category: string; theme?: string; short?: string }) {
  const style = CATEGORY_THEME[theme || "blue"] || CATEGORY_THEME.blue;
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1", style.bg, style.text, style.ring)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} />
      {short || category}
    </span>
  );
}

export function StatusBadge({ phase, status }: { phase?: string; status?: string }) {
  const value = phase || status;
  const map: Record<string, { tone: any; label: string }> = {
    open: { tone: "info", label: "Entries open" },
    awaiting_players: { tone: "warning", label: "Awaiting players" },
    live: { tone: "success", label: "Live" },
    settling: { tone: "warning", label: "Settling" },
    completed: { tone: "neutral", label: "Completed" },
    cancelled: { tone: "danger", label: "Cancelled" },
  };
  const meta = map[value || ""] || { tone: "neutral", label: status || "—" };
  return (
    <Badge tone={meta.tone} dot>
      {meta.label}
    </Badge>
  );
}

/* ------------------------------------------------------------------ Avatar */
export function Avatar({
  name,
  color = "blue",
  size = "md",
  className,
  isDemo,
}: {
  name?: string | null;
  color?: string;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string;
  isDemo?: boolean;
}) {
  const sizes = {
    xs: "h-6 w-6 text-[9px]",
    sm: "h-8 w-8 text-[11px]",
    md: "h-10 w-10 text-xs",
    lg: "h-12 w-12 text-sm",
    xl: "h-20 w-20 text-xl",
  };
  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center rounded-full font-bold ring-2 ring-surface", AVATAR_COLORS[color] || AVATAR_COLORS.blue, sizes[size], className)}>
      {initials(name)}
      {isDemo ? (
        <span className="absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-surface bg-gold px-1 text-[7px] font-black uppercase leading-[10px] text-[#2a1c00]">
          D
        </span>
      ) : null}
    </span>
  );
}

export function AvatarPile({ participants, max = 4 }: { participants: any[]; max?: number }) {
  const shown = participants.slice(0, max);
  return (
    <div className="flex items-center">
      <div className="flex -space-x-2.5">
        {shown.map((p, index) => {
          const user = p.user || p;
          return (
            <Avatar
              key={user.id || index}
              name={user.display_name}
              color={user.avatar_color}
              size="sm"
            />
          );
        })}
      </div>
      {participants.length > max ? (
        <span className="ml-2 text-xs font-semibold text-muted">+{participants.length - max}</span>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------- Coin */
export function CoinLogo({ src, symbol, size = 28, className }: { src?: string | null; symbol?: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <span
        className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-brand-500/10 font-bold text-brand-600 ring-1 ring-line dark:text-brand-300", className)}
        style={{ width: size, height: size, fontSize: Math.max(8, size * 0.32) }}
      >
        {(symbol || "?").slice(0, 3)}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={symbol || "coin"}
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-full bg-elevated object-cover", className)}
      style={{ width: size, height: size }}
    />
  );
}

/* ---------------------------------------------------------------- Sparkline */
export function Sparkline({
  data,
  width = 104,
  height = 34,
  className,
  strokeWidth = 1.8,
  fill = true,
}: {
  data?: number[] | null;
  width?: number;
  height?: number;
  className?: string;
  strokeWidth?: number;
  fill?: boolean;
}) {
  const path = useMemo(() => {
    const values = (data || []).filter((n) => Number.isFinite(n));
    if (values.length < 2) return null;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const pad = 2;
    const points = values.map((value, index) => {
      const x = pad + (index / (values.length - 1)) * (width - pad * 2);
      const y = pad + (1 - (value - min) / range) * (height - pad * 2);
      return [x, y] as const;
    });
    const line = points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
    const area = `${line} L${width - pad} ${height - pad} L${pad} ${height - pad} Z`;
    return { line, area, up: values[values.length - 1] >= values[0] };
  }, [data, width, height]);

  if (!path) return <div className={cn("rounded bg-line/40", className)} style={{ width, height }} />;
  const color = path.up ? "#145c3a" : "#e4542f";
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden="true">
      {fill ? <path d={path.area} fill={color} opacity="0.1" /> : null}
      <path d={path.line} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ---------------------------------------------------------------- Countdown */
export function Countdown({ target, className, blocks = false }: { target?: string | null; className?: string; blocks?: boolean }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const parts = countdownParts(target);
  if (!blocks) return <span className={cn("mono text-sm", className)}>{countdownLabel(target)}</span>;
  if (parts.total <= 0) return <span className={cn("text-sm font-semibold text-muted", className)}>Locked</span>;
  const blocksData = [
    { label: "days", value: parts.days },
    { label: "hrs", value: parts.hours },
    { label: "min", value: parts.minutes },
    { label: "sec", value: parts.seconds },
  ];
  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      {blocksData.map((part) => (
        <div key={part.label} className="min-w-10 rounded-lg bg-elevated px-1.5 py-1.5 text-center ring-1 ring-line">
          <div className="mono text-sm font-bold leading-none">{String(part.value).padStart(2, "0")}</div>
          <div className="mt-0.5 text-[8px] font-semibold uppercase tracking-wider text-muted">{part.label}</div>
        </div>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------- Value bits */
export function Movement({ value, compact = false }: { value: number; compact?: boolean }) {
  if (!value) {
    return (
      <span className={cn("inline-flex items-center gap-0.5 text-xs font-semibold text-muted", compact && "text-[11px]")}>
        <Minus className="h-3 w-3" /> {!compact ? "0" : ""}
      </span>
    );
  }
  const up = value > 0;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-bold", up ? "text-brand-700 dark:text-brand-300" : "text-coral dark:text-[#ff8a6b]")}>
      {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
      {Math.abs(value)}
    </span>
  );
}

export function Delta({ value, className, digits = 2 }: { value: number; className?: string; digits?: number }) {
  return <span className={cn("font-semibold", cxTone(value), className)}>{pct(value, { digits })}</span>;
}

export function PriceChange({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-bold", cxTone(value), className)}>
      {value >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
      {pct(value)}
    </span>
  );
}

export function Metric({
  label,
  value,
  hint,
  tone,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "up" | "down" | "default";
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className={cn("mt-1 text-xl font-bold tracking-tight sm:text-2xl", tone === "up" && "metric-up", tone === "down" && "metric-down")}>{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function LiveDot({ label = "Live data" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted">
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
      </span>
      {label}
    </span>
  );
}

/* ------------------------------------------------------------------- Tabs */
export function Tabs({
  tabs,
  value,
  onChange,
  className,
  size = "md",
}: {
  tabs: { value: string; label: ReactNode; count?: number }[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div className={cn("no-scrollbar flex gap-1 overflow-x-auto rounded-xl bg-elevated p-1 ring-1 ring-line", className)}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          onClick={() => onChange(tab.value)}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-lg font-semibold transition",
            size === "sm" ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-2 text-xs sm:text-[13px]",
            value === tab.value ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink",
          )}
        >
          {tab.label}
          {typeof tab.count === "number" ? (
            <span className={cn("rounded-full px-1.5 text-[10px]", value === tab.value ? "bg-brand-500/10 text-brand-600 dark:text-brand-300" : "bg-line/70 text-muted")}>
              {tab.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Modal */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", handler);
    };
  }, [open, onClose]);

  if (!open) return null;
  const widths = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" };
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true">
      <button className="absolute inset-0 bg-navy-deep/70 backdrop-blur-sm" onClick={onClose} aria-label="Close dialog" />
      <div className={cn("relative max-h-[92vh] w-full animate-rise overflow-y-auto rounded-t-3xl border border-line bg-surface shadow-lift sm:rounded-3xl", widths[size])}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-surface/95 px-5 py-4 backdrop-blur sm:px-6">
          <div>
            {title ? <h3 className="text-lg font-bold">{title}</h3> : null}
            {description ? <p className="mt-0.5 text-xs leading-relaxed text-muted">{description}</p> : null}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted transition hover:bg-elevated hover:text-ink" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 py-5 sm:px-6">{children}</div>
        {footer ? <div className="sticky bottom-0 border-t border-line bg-surface/95 px-5 py-4 backdrop-blur sm:px-6">{footer}</div> : null}
      </div>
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
  confirmLabel = "Confirm",
  tone = "primary",
  loading,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  tone?: "primary" | "danger";
  loading?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant={tone === "danger" ? "danger" : "primary"} size="sm" onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="text-sm leading-relaxed text-muted">{description}</div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ Misc */
export function ProgressBar({
  value,
  tone = "brand",
  className,
}: {
  value: number;
  tone?: "brand" | "success" | "gold" | "danger";
  className?: string;
}) {
  const tones = {
    brand: "bg-brand-500",
    success: "bg-emerald-500",
    gold: "bg-gold",
    danger: "bg-rose-500",
  };
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-line/70", className)}>
      <div
        className={cn("h-full rounded-full transition-[width] duration-700", tones[tone])}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} />;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-5 w-5 animate-spin text-muted", className)} />;
}

export function LoadingPage({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
      <Spinner className="h-7 w-7 text-brand-500" />
      <p className="text-sm font-medium text-muted">{label}…</p>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-elevated/50 px-6 py-12 text-center", className)}>
      {icon ? <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-500/10 text-brand-600 dark:text-brand-300">{icon}</div> : null}
      <h3 className="text-base font-bold">{title}</h3>
      {description ? <p className="mt-1 max-w-md text-sm leading-relaxed text-muted">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  size = "sm",
  variant = "secondary",
  className,
}: {
  value: string;
  label?: string;
  copiedLabel?: string;
  size?: "sm" | "md";
  variant?: ButtonProps["variant"];
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      className={className}
      icon={copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
      onClick={async () => {
        await copyToClipboard(value);
        setCopied(true);
        toast.success("Copied to clipboard.");
        window.setTimeout(() => setCopied(false), 1800);
      }}
    >
      {copied ? copiedLabel : label}
    </Button>
  );
}

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggle } = useTheme();
  return (
    <button
      onClick={toggle}
      aria-label={`Switch to ${theme === "dark" ? "paper" : "night match"} theme`}
      className={cn(
        "relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-muted transition hover:text-ink",
        className,
      )}
    >
      {theme === "dark" ? (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </button>
  );
}

export function WalletAddress({ address, className }: { address: string; className?: string }) {
  return (
    <span className={cn("mono rounded-md bg-elevated px-1.5 py-0.5 text-[11px] text-muted ring-1 ring-line", className)}>
      {shortAddress(address)}
    </span>
  );
}

export function Segmented({
  options,
  value,
  onChange,
  className,
}: {
  options: { value: string; label: ReactNode }[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("inline-flex rounded-xl bg-elevated p-1 ring-1 ring-line", className)}>
      {options.map((option) => (
        <button
          key={option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
            value === option.value ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn("input", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn("input min-h-24 resize-y", className)} {...props} />;
}

export function Select({
  value,
  onChange,
  children,
  className,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={cn("relative", className)}>
      <select
        value={value}
        onChange={onChange}
        className="input appearance-none pr-9"
        {...props}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
    </div>
  );
}

export function ValueWithCurrency({ value, currency = "virtual USDC" }: { value: number; currency?: string }) {
  return (
    <span>
      {money(value)}{" "}
      <span className="text-xs font-medium text-muted">{currency}</span>
    </span>
  );
}

export function StatBlock({
  label,
  value,
  sub,
  icon,
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-2xl border border-line bg-surface p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</p>
        {icon ? <span className="text-muted">{icon}</span> : null}
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight">{value}</p>
      {sub ? <div className="mt-1 text-xs text-muted">{sub}</div> : null}
    </div>
  );
}
