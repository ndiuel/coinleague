import { Link } from "react-router-dom";
import { cn } from "../lib/utils";

export function LogoMark({ className, size = 34, light = false }: { className?: string; size?: number; light?: boolean }) {
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-[3px] border",
        light ? "border-white/35 bg-white/5 text-[#f7f3e9]" : "border-action-700 bg-action-600 text-[#f2eee3] dark:border-[#e8e2d3] dark:bg-[#e8e2d3] dark:text-[#171711]",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 40 40" width={size * 0.76} height={size * 0.76} aria-hidden="true">
        <text
          x="20"
          y="27"
          textAnchor="middle"
          fontFamily="'Instrument Serif', Georgia, serif"
          fontSize="19"
          fontWeight="600"
          letterSpacing="-1"
          fill="currentColor"
        >
          CL
        </text>
        <path d="M10 32h20" stroke="currentColor" strokeWidth="1" opacity="0.45" />
      </svg>
      <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-electric ring-1 ring-ink/40 dark:ring-0" />
    </span>
  );
}

export function Logo({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  return (
    <Link to="/" className="group inline-flex items-center gap-2.5" aria-label="CoinLeague home">
      <LogoMark size={compact ? 30 : 34} light={light} className="transition group-hover:opacity-90" />
      {!compact ? (
        <span className="flex flex-col leading-none">
          <span className={cn("font-display text-[21px] font-bold tracking-[-0.03em]", light ? "text-[#f7f3e9]" : "text-ink")}>
            CoinLeague
          </span>
          <span className={cn("mt-1 text-[7.5px] font-bold uppercase tracking-[0.22em]", light ? "text-white/45" : "text-muted")}>
            Fantasy crypto · Est. 2026
          </span>
        </span>
      ) : null}
    </Link>
  );
}
