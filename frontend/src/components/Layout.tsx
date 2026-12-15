import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BookOpen,
  ChevronDown,
  Compass,
  Gauge,
  LayoutGrid,
  LogOut,
  Menu,
  Plus,
  Settings,
  Shield,
  Sparkles,
  Trophy,
  Wallet,
  X,
} from "lucide-react";
import { useSession } from "../lib/session";
import { cn, shortAddress } from "../lib/utils";
import { AuthDialog } from "./AuthDialog";
import { Logo } from "./Logo";
import { Avatar, Badge, Button, ThemeToggle } from "./ui";

const NAV = [
  { to: "/leagues", label: "Leagues", icon: Compass },
  { to: "/leaderboard", label: "Leaderboard", icon: Trophy },
  { to: "/demo", label: "Demo", icon: Sparkles },
  { to: "/rules", label: "How it works", icon: BookOpen },
];

function UserMenu() {
  const { session, logout, isAdmin } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    function handler(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  if (!session?.user) return null;
  const user = session.user;

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-xl border border-line bg-surface py-1 pl-1 pr-2.5 transition hover:bg-elevated"
      >
        <Avatar name={user.display_name} color={user.avatar_color} size="sm" isDemo={user.is_demo} />
        <span className="hidden max-w-28 truncate text-xs font-bold sm:block">{user.display_name}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 text-muted transition", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="absolute right-0 top-12 z-50 w-64 animate-rise overflow-hidden rounded-2xl border border-line bg-surface p-1.5 shadow-lift">
          <div className="rounded-xl bg-elevated/70 p-3">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-bold">{user.display_name}</p>
              {user.is_demo ? <Badge tone="gold">Demo</Badge> : <Badge tone="success">Wallet</Badge>}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-muted">@{user.handle}</p>
            {user.wallet_address ? <p className="mono mt-1 text-[10px] text-muted">{shortAddress(user.wallet_address, 5)}</p> : null}
          </div>
          <div className="mt-1">
            {[
              { label: "Dashboard", to: "/dashboard", icon: Gauge },
              { label: "My leagues", to: "/dashboard?tab=leagues", icon: LayoutGrid },
              { label: "Wallet & receipts", to: "/wallet", icon: Wallet },
              { label: "Create a league", to: "/create", icon: Plus },
            ].map((item) => (
              <button
                key={item.to}
                onClick={() => {
                  setOpen(false);
                  navigate(item.to);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-muted transition hover:bg-elevated hover:text-ink"
              >
                <item.icon className="h-3.5 w-3.5" /> {item.label}
              </button>
            ))}
            {isAdmin ? (
              <button
                onClick={() => {
                  setOpen(false);
                  navigate("/admin");
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-muted transition hover:bg-elevated hover:text-ink"
              >
                <Shield className="h-3.5 w-3.5" /> Admin
              </button>
            ) : null}
            <div className="my-1 h-px bg-line" />
            <button
              onClick={async () => {
                setOpen(false);
                await logout();
                navigate("/");
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-rose-600 transition hover:bg-rose-500/10 dark:text-rose-400"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DemoRibbon() {
  const { isDemo } = useSession();
  if (!isDemo) return null;
  return (
    <div className="border-b border-line bg-elevated/70">
      <div className="shell flex flex-wrap items-center justify-between gap-2 py-1.5 text-[11px] font-semibold text-muted">
        <div className="flex items-center gap-2">
          <Badge tone="gold" className="shrink-0">Demo mode</Badge>
          <span>Virtual portfolios · demo prizes simulated · Devnet USDC test tokens have no real value.</span>
        </div>
        <Link to="/wallet" className="font-bold underline underline-offset-2 hover:no-underline">
          Wallet & on-chain receipts
        </Link>
      </div>
    </div>
  );
}

function MobileTabBar() {
  const { isAuthenticated, openAuth } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const items = [
    { to: "/", label: "Home", icon: Gauge, exact: true },
    { to: "/leagues", label: "Leagues", icon: Compass },
    { to: "/create", label: "Create", icon: Plus, primary: true },
    { to: "/leaderboard", label: "Ranks", icon: Trophy },
    { to: "/dashboard", label: "Profile", icon: Sparkles, auth: true },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <div className="grid h-16 grid-cols-5">
        {items.map((item) => {
          const active = item.exact ? location.pathname === item.to : location.pathname.startsWith(item.to);
          if (item.primary) {
            return (
              <button
                key={item.to}
                onClick={() => navigate(item.to)}
                className="relative flex flex-col items-center justify-center"
                aria-label={item.label}
              >
                <span className="absolute -top-4 flex h-12 w-12 items-center justify-center rounded-[4px] bg-action-600 text-[#f7f3e9] ring-4 ring-app dark:bg-[#e8e2d3] dark:text-[#171711]">
                  <item.icon className="h-5 w-5" />
                </span>
                <span className="mt-7 text-[9px] font-bold uppercase tracking-wide text-muted">{item.label}</span>
              </button>
            );
          }
          return (
            <button
              key={item.to}
              onClick={() => {
                if (item.auth && !isAuthenticated) {
                  openAuth();
                  return;
                }
                navigate(item.to);
              }}
              className={cn(
                "flex flex-col items-center justify-center gap-1 text-[9px] font-bold uppercase tracking-wide transition",
                active ? "text-brand-600 dark:text-brand-300" : "text-muted",
              )}
            >
              <item.icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.8} />
              {item.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function Layout() {
  const { isAuthenticated, openAuth, session } = useSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen flex-col bg-app">
      <header className="sticky top-0 z-40 border-b border-line bg-app/85 backdrop-blur-xl">
        <div className="accent-stripe h-[3px] w-full" />
        <div className="shell flex h-16 items-center justify-between gap-4">
          <div className="flex items-center gap-7">
            <Logo />
            <nav className="hidden items-center gap-1 lg:flex">
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      "border-b-2 px-1 py-5 text-[10.5px] font-bold uppercase tracking-[0.12em] transition",
                      isActive ? "border-action-600 text-ink dark:border-electric" : "border-transparent text-muted hover:text-ink",
                    )
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle className="hidden sm:inline-flex" />
            {isAuthenticated ? (
              <>
                <Link to="/create" className="hidden sm:block">
                  <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />}>
                    Create league
                  </Button>
                </Link>
                <UserMenu />
              </>
            ) : (
              <>
                <Button variant="ghost" size="sm" className="hidden sm:inline-flex" onClick={openAuth}>
                  Sign in
                </Button>
                <Button size="sm" onClick={openAuth} icon={<Sparkles className="h-3.5 w-3.5" />}>
                  Explore demo
                </Button>
              </>
            )}
            <button
              onClick={() => setMobileOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-muted lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
          </div>
        </div>
        <DemoRibbon />
      </header>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button className="absolute inset-0 bg-navy-deep/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} aria-label="Close menu" />
          <div className="absolute right-0 top-0 h-full w-[86%] max-w-sm animate-rise border-l border-line bg-surface p-5 shadow-lift">
            <div className="flex items-center justify-between">
              <Logo />
              <button onClick={() => setMobileOpen(false)} className="rounded-lg p-2 text-muted hover:bg-elevated" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-6 space-y-1">
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold",
                      isActive ? "bg-elevated text-ink" : "text-muted",
                    )
                  }
                >
                  <item.icon className="h-4 w-4" /> {item.label}
                </NavLink>
              ))}
              <NavLink to="/wallet" className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-muted">
                <Wallet className="h-4 w-4" /> Wallet & receipts
              </NavLink>
              <NavLink to="/admin" className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-muted">
                <Settings className="h-4 w-4" /> Admin
              </NavLink>
            </div>
            <div className="mt-6 border-t border-line pt-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted">Appearance</span>
                <ThemeToggle />
              </div>
            </div>
            <div className="mt-6">
              {isAuthenticated ? (
                <Link to="/create" className="block">
                  <Button className="w-full" icon={<Plus className="h-4 w-4" />}>Create a league</Button>
                </Link>
              ) : (
                <Button className="w-full" onClick={() => { setMobileOpen(false); openAuth(); }} icon={<Sparkles className="h-4 w-4" />}>
                  Explore in demo mode
                </Button>
              )}
            </div>
            {session?.user ? (
              <div className="mt-6 rounded-xl bg-elevated p-3">
                <div className="flex items-center gap-2">
                  <Avatar name={session.user.display_name} color={session.user.avatar_color} size="sm" isDemo={session.user.is_demo} />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold">{session.user.display_name}</p>
                    <p className="truncate text-[10px] text-muted">@{session.user.handle}</p>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <main className="flex-1 pb-20 lg:pb-0">
        <Outlet />
      </main>

      <footer className="mt-10 border-t border-line bg-surface">
        <div className="shell grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <Logo />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted">
              Draft your portfolio. Challenge your friends. Rule the market.
              A fantasy league for crypto — no real money, just bragging rights.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge tone="info">CoinGecko market data</Badge>
              <Badge tone="violet">Solana Devnet</Badge>
              <Badge tone="gold">Simulated prizes</Badge>
            </div>
          </div>
          <div>
            <p className="eyebrow mb-3">Product</p>
            <div className="flex flex-col gap-2 text-sm text-muted">
              <Link to="/leagues" className="hover:text-ink">Browse leagues</Link>
              <Link to="/create" className="hover:text-ink">Create a league</Link>
              <Link to="/leaderboard" className="hover:text-ink">Global leaderboard</Link>
              <Link to="/demo" className="hover:text-ink">Demo competitions</Link>
            </div>
          </div>
          <div>
            <p className="eyebrow mb-3">Learn</p>
            <div className="flex flex-col gap-2 text-sm text-muted">
              <Link to="/rules" className="hover:text-ink">How scoring works</Link>
              <Link to="/rules#virtual" className="hover:text-ink">Virtual investing</Link>
              <Link to="/wallet" className="hover:text-ink">Wallet & Devnet</Link>
              <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className="hover:text-ink">Data by CoinGecko API</a>
            </div>
          </div>
        </div>
        <div className="border-t border-line">
          <div className="shell flex flex-col gap-2 py-5 text-[11px] leading-relaxed text-muted sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} CoinLeague. A hackathon demonstration, not a financial product.</p>
            <p>
              Data by{" "}
              <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer" className="underline decoration-line underline-offset-2 hover:text-ink">
                CoinGecko API
              </a>{" "}
              · On-chain receipts on Solana Devnet. No real money changes hands.
            </p>
          </div>
        </div>
      </footer>

      <MobileTabBar />
      <AuthDialog />
    </div>
  );
}
