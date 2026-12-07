import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "./utils";

type ToastTone = "success" | "error" | "info";
type ToastItem = { id: number; message: string; tone: ToastTone; title?: string };

type ToastContextValue = {
  push: (message: string, tone?: ToastTone, title?: string) => void;
  success: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
};

const ToastContext = createContext<ToastContextValue>({
  push: () => {},
  success: () => {},
  error: () => {},
  info: () => {},
});

let counter = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const remove = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (message: string, tone: ToastTone = "info", title?: string) => {
      const id = ++counter;
      setItems((current) => [...current.slice(-3), { id, message, tone, title }]);
      window.setTimeout(() => remove(id), 4800);
    },
    [remove],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      push,
      success: (message, title) => push(message, "success", title),
      error: (message, title) => push(message, "error", title),
      info: (message, title) => push(message, "info", title),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[90] flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:left-auto sm:right-6 sm:items-end sm:px-0">
        {items.map((item) => {
          const Icon = item.tone === "success" ? CheckCircle2 : item.tone === "error" ? AlertTriangle : Info;
          return (
            <div
              key={item.id}
              className={cn(
                "pointer-events-auto flex w-full max-w-sm animate-rise items-start gap-3 rounded-2xl border p-3.5 shadow-lift backdrop-blur",
                item.tone === "success" && "border-emerald-500/30 bg-emerald-50/95 text-emerald-950 dark:bg-emerald-950/90 dark:text-emerald-50",
                item.tone === "error" && "border-rose-500/30 bg-rose-50/95 text-rose-950 dark:bg-rose-950/90 dark:text-rose-50",
                item.tone === "info" && "border-line bg-surface/95 text-ink",
              )}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                {item.title ? <p className="text-xs font-bold uppercase tracking-wide opacity-70">{item.title}</p> : null}
                <p className="text-sm font-medium leading-snug">{item.message}</p>
              </div>
              <button onClick={() => remove(item.id)} className="rounded-lg p-1 opacity-60 transition hover:opacity-100" aria-label="Dismiss">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
