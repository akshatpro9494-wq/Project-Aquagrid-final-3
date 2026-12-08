import { create } from 'zustand';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import { useAppStore } from '../../app/store';
import { getDictionary } from '../../i18n';
import { springSnappy } from '../../styles/motion';

export type ToastTone = 'info' | 'success' | 'warning';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastStore {
  items: ToastItem[];
  push: (message: string, tone?: ToastTone, durationMs?: number) => number;
  dismiss: (id: number) => void;
  clear: () => void;
}

let toastSeq = 0;
const timers = new Map<number, number>();

export const useToastStore = create<ToastStore>((set) => ({
  items: [],
  push: (message, tone = 'success', durationMs = 3200) => {
    toastSeq += 1;
    const id = toastSeq;
    set((state) => ({
      // Keep at most 3 simultaneous toasts so glass blur stays within GPU budget
      items: [...state.items.slice(-2), { id, message, tone }],
    }));
    if (durationMs > 0 && typeof window !== 'undefined') {
      const handle = window.setTimeout(() => {
        timers.delete(id);
        set((state) => ({ items: state.items.filter((t) => t.id !== id) }));
      }, durationMs);
      timers.set(id, handle);
    }
    return id;
  },
  dismiss: (id) => {
    const handle = timers.get(id);
    if (handle !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(handle);
      timers.delete(id);
    }
    set((state) => ({ items: state.items.filter((t) => t.id !== id) }));
  },
  clear: () => {
    if (typeof window !== 'undefined') {
      for (const handle of timers.values()) {
        window.clearTimeout(handle);
      }
    }
    timers.clear();
    set({ items: [] });
  },
}));

/** Imperative helper to trigger an accessible floating glass toast anywhere. */
export function showToast(
  message: string,
  tone: ToastTone = 'success',
  durationMs = 3200,
): number {
  return useToastStore.getState().push(message, tone, durationMs);
}

const TONE_ICON: Record<ToastTone, { icon: typeof CheckCircle2; color: string }> = {
  success: { icon: CheckCircle2, color: 'text-status-restored' },
  info: { icon: Info, color: 'text-accent' },
  warning: { icon: AlertTriangle, color: 'text-status-unconfirmed' },
};

/**
 * Floating accessible liquid-glass toast stack (`aria-live="polite"`).
 * Positioned bottom-center on desktop and top-center on mobile so it never
 * overlaps the mobile bottom `GlassTabBar` or the floating bottom-right `ChatDrawer`.
 */
export function ToastViewport() {
  const items = useToastStore((s) => s.items);
  const dismiss = useToastStore((s) => s.dismiss);
  const language = useAppStore((s) => s.language);
  const t = getDictionary(language);

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed inset-x-4 top-16 z-50 flex flex-col items-center gap-2 md:top-auto md:bottom-5"
    >
      <AnimatePresence initial={false}>
        {items.map((item) => {
          const cfg = TONE_ICON[item.tone];
          const Icon = cfg.icon;
          return (
            <motion.div
              key={item.id}
              role="status"
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={springSnappy}
              className="liquid-glass pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-[var(--radius-pill)] px-3.5 py-2 text-xs font-medium text-text shadow-lg"
            >
              <Icon className={`h-4 w-4 shrink-0 ${cfg.color}`} aria-hidden="true" />
              <span className="leading-snug">{item.message}</span>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label={t.toasts.dismiss}
                className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-text-secondary hover:bg-text/8 hover:text-text cursor-pointer transition-colors"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
