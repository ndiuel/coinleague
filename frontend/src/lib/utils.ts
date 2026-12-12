import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function money(value: number | null | undefined, opts: { compact?: boolean; digits?: number } = {}) {
  const raw = Number(value ?? 0);
  if (!Number.isFinite(raw)) return "$0";
  if (opts.compact) {
    const abs = Math.abs(raw);
    if (abs >= 1_000_000_000) return `$${(raw / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `$${(raw / 1_000_000).toFixed(2)}M`;
    if (abs >= 10_000) return `$${(raw / 1_000).toFixed(1)}K`;
  }
  const digits = opts.digits ?? (Math.abs(raw) < 1 ? 4 : 2);
  // Avoid "-$0.00" from tiny floating-point drift, without zeroing real
  // sub-cent token prices displayed with more precision.
  const n = Math.abs(raw) < 0.5 * 10 ** -digits ? 0 : raw;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Math.min(digits, 2),
    maximumFractionDigits: digits,
  }).format(n);
}

export function num(value: number | null | undefined, digits = 2) {
  const n = Number(value ?? 0);
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number.isFinite(n) ? n : 0);
}

export function pct(value: number | null | undefined, opts: { sign?: boolean; digits?: number } = {}) {
  const n = Number(value ?? 0);
  const digits = opts.digits ?? 2;
  const prefix = opts.sign !== false && n > 0 ? "+" : "";
  return `${prefix}${n.toFixed(digits)}%`;
}

export function signedMoney(value: number | null | undefined, digits = 2) {
  const n = Number(value ?? 0);
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${money(Math.abs(n), { digits })}`;
}

export function shortAddress(address?: string | null, chars = 4) {
  if (!address) return "";
  return `${address.slice(0, chars)}…${address.slice(-chars)}`;
}

export function relativeTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (!Number.isFinite(seconds)) return "";
  const future = seconds < 0;
  const abs = Math.abs(seconds);
  const units: [number, string][] = [
    [60, "sec"],
    [3600, "min"],
    [86400, "hr"],
    [604800, "day"],
    [2629800, "wk"],
    [31557600, "mo"],
  ];
  if (abs < 10) return future ? "in a moment" : "just now";
  for (let i = 0; i < units.length; i++) {
    const [limit, label] = units[i];
    if (abs < limit || i === units.length - 1) {
      const divisor = i === 0 ? 1 : units[i - 1][0];
      const amount = Math.max(1, Math.floor(abs / divisor));
      return future ? `in ${amount} ${label}${amount === 1 ? "" : "s"}` : `${amount} ${label}${amount === 1 ? "" : "s"} ago`;
    }
  }
  return "";
}

export function formatDate(value?: string | null, opts: Intl.DateTimeFormatOptions = {}) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...opts,
  }).format(new Date(value));
}

export function formatShortDate(value?: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(value));
}

export function countdownParts(target?: string | null) {
  if (!target) return { days: 0, hours: 0, minutes: 0, seconds: 0, total: 0 };
  const total = Math.max(0, Math.floor((new Date(target).getTime() - Date.now()) / 1000));
  return {
    total,
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

export function countdownLabel(target?: string | null) {
  const { total, days, hours, minutes } = countdownParts(target);
  if (total <= 0) return "Ended";
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function phaseLabel(phase?: string, status?: string) {
  switch (phase || status) {
    case "open":
      return "Entries open";
    case "awaiting_players":
      return "Awaiting players";
    case "live":
      return "Live now";
    case "settling":
      return "Settling";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    default:
      return status || "—";
  }
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export function initials(name?: string | null) {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

export function cxTone(value: number) {
  return value > 0 ? "metric-up" : value < 0 ? "metric-down" : "text-muted";
}

export function copyToClipboard(text: string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const el = document.createElement("textarea");
  el.value = text;
  document.body.appendChild(el);
  el.select();
  document.execCommand("copy");
  el.remove();
  return Promise.resolve();
}

export const AVATAR_COLORS: Record<string, string> = {
  blue: "bg-action-600/12 text-action-700 dark:text-[#9aa6ff]",
  violet: "bg-plum/15 text-plum dark:text-[#c9a7ea]",
  teal: "bg-sage/25 text-brand-700 dark:text-sage",
  amber: "bg-ochre/20 text-[#8a611d] dark:text-ochre",
  rose: "bg-coral/15 text-[#c33f22] dark:text-[#ff8a6b]",
  green: "bg-brand-700/15 text-brand-800 dark:text-brand-300",
  indigo: "bg-action-500/10 text-action-700 dark:text-[#bcc4ff]",
  orange: "bg-coral/15 text-[#c33f22] dark:text-[#ff8a6b]",
};

export const CATEGORY_THEME: Record<string, { bg: string; text: string; ring: string; dot: string }> = {
  blue: { bg: "bg-action-600/8", text: "text-action-700 dark:text-[#9aa6ff]", ring: "ring-action-600/25", dot: "bg-action-600" },
  violet: { bg: "bg-plum/10", text: "text-plum dark:text-[#c9a7ea]", ring: "ring-plum/25", dot: "bg-plum" },
  teal: { bg: "bg-sage/20", text: "text-brand-700 dark:text-sage", ring: "ring-sage/35", dot: "bg-sage" },
  amber: { bg: "bg-ochre/15", text: "text-[#8a611d] dark:text-ochre", ring: "ring-ochre/30", dot: "bg-ochre" },
  rose: { bg: "bg-coral/12", text: "text-[#c33f22] dark:text-[#ff8a6b]", ring: "ring-coral/25", dot: "bg-coral" },
  green: { bg: "bg-brand-700/10", text: "text-brand-800 dark:text-brand-300", ring: "ring-brand-700/25", dot: "bg-brand-700" },
  indigo: { bg: "bg-action-500/10", text: "text-action-700 dark:text-[#bcc4ff]", ring: "ring-action-500/25", dot: "bg-action-500" },
  orange: { bg: "bg-coral/15", text: "text-[#c33f22] dark:text-[#ff8a6b]", ring: "ring-coral/25", dot: "bg-coral" },
  sky: { bg: "bg-[#5f7a8a]/10", text: "text-[#4f6a7a] dark:text-[#a7c0cc]", ring: "ring-[#5f7a8a]/20", dot: "bg-[#5f7a8a]" },
};

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
