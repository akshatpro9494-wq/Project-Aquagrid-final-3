import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, MessageCircle, RotateCcw, Send, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAppStore } from '../../app/store';
import type { DatasetBundle, IncidentSource, Provenance } from '../../data/types';
import { GlassButton } from '../../components/ui/GlassButton';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { SourceCitation } from '../../components/ui/SourceCitation';
import { useFocusTrap } from '../../components/ui/useFocusTrap';
import { getDictionary } from '../../i18n';
import { springSmooth, springSnappy } from '../../styles/motion';
import { buildLocalHelpAnswer } from './localHelp';

type ChatEngineMode = 'claude' | 'offline';

interface ChatMessage {
  id: string;
  sender: 'assistant' | 'user';
  text: string;
  mode?: ChatEngineMode;
  model?: string;
  provenances?: Provenance[];
  sources?: IncidentSource[];
  retryQuery?: string;
  usedFallback?: boolean;
}

const VALID_PROVENANCES: ReadonlySet<string> = new Set<Provenance>([
  'VERIFIED_PUBLIC',
  'PUBLIC_OLD',
  'USER_ENTERED',
  'SYNTHETIC',
  'MODEL_OUTPUT',
]);

function buildCompactContextSummary(data: DatasetBundle | null): string {
  if (!data) return '';
  return JSON.stringify({
    refreshed: data.meta.lastSuccessfulRefresh,
    plants: data.plants.map((p) => `${p.name.en} (${p.capacityMld} MLD)`),
    tankCount: data.tanks.length,
    incidents: data.incidents.map((i) => ({
      id: i.id,
      title: i.title.en,
      lastReportedAt: i.lastReportedAt,
      expectedRestoreAt: i.expectedRestoreAt,
      restoredAt: i.restoredAt,
    })),
  }).slice(0, 2400);
}

/**
 * Grounded AquaGrid Help Drawer:
 * - Calls server-side `/api/chat` (Anthropic Claude or Anthropic-compatible gateway)
 * - Seamlessly falls back to deterministic local grounded help when offline,
 *   unconfigured (`503`), or running without the serverless route (`404`)
 * - Shows dynamic status badge (`Claude API · Grounded` vs `Offline Help Fallback`),
 *   inline citations, provenance badges, retry control, and persistent EN/HI disclaimer.
 */
export function ChatDrawer() {
  const { chatOpen, toggleChat, closeChat, data, language, referenceNowIso, replayActive } =
    useAppStore();
  const location = useLocation();
  const t = getDictionary(language);

  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [engineMode, setEngineMode] = useState<ChatEngineMode>('offline');
  const [lastModel, setLastModel] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const seqRef = useRef(0);

  const isMapRoute =
    location.pathname === '/citizen/map' || location.pathname === '/admin/map';

  useFocusTrap(drawerRef, chatOpen, closeChat);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, chatOpen, isLoading]);

  const submitQuery = async (raw: string, isRetry = false) => {
    const trimmed = raw.trim();
    if (!trimmed || isLoading) return;

    const nowIso = referenceNowIso ?? new Date().toISOString();
    const historySnapshot = messages
      .slice(-8)
      .map((m) => ({
        role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
        content: m.text.slice(0, 700),
      }));

    seqRef.current += 1;
    const idBase = seqRef.current;

    if (!isRetry) {
      setMessages((prev) => [
        ...prev,
        { id: `u-${idBase}`, sender: 'user', text: trimmed },
      ]);
      setInput('');
    }

    // Immediate offline fallback if browser reports offline
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const local = buildLocalHelpAnswer(trimmed, data, language, nowIso);
      setEngineMode('offline');
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${idBase}`,
          sender: 'assistant',
          text: local.text,
          mode: 'offline',
          provenances: local.provenances,
          sources: local.sources,
          usedFallback: true,
        },
      ]);
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        signal: AbortSignal.timeout(35000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          language,
          history: historySnapshot,
          contextSummary: buildCompactContextSummary(data),
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (response.ok && contentType.includes('application/json')) {
        const payload = (await response.json()) as {
          reply?: string;
          mode?: string;
          model?: string;
          citations?: IncidentSource[];
          provenances?: string[];
        };

        if (typeof payload.reply === 'string' && payload.reply.trim().length > 0) {
          const validProvenances = (payload.provenances ?? []).filter((p): p is Provenance =>
            VALID_PROVENANCES.has(p),
          );
          const validCitations = Array.isArray(payload.citations)
            ? payload.citations.filter(
                (c) =>
                  c &&
                  typeof c.name === 'string' &&
                  typeof c.url === 'string' &&
                  /^https?:\/\//i.test(c.url),
              )
            : [];

          setEngineMode('claude');
          setLastModel(typeof payload.model === 'string' ? payload.model : null);
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${idBase}`,
              sender: 'assistant',
              text: payload.reply!.trim(),
              mode: 'claude',
              model: payload.model,
              provenances: validProvenances.length > 0 ? validProvenances : ['MODEL_OUTPUT'],
              sources: validCitations,
            },
          ]);
          return;
        }
      }

      // 503 (no key configured) or 404 (local Vite dev without serverless runtime) -> silent graceful fallback
      const isTransient = response.status === 429 || response.status >= 500 && response.status !== 503;
      const local = buildLocalHelpAnswer(trimmed, data, language, nowIso);
      setEngineMode('offline');
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${idBase}`,
          sender: 'assistant',
          text: local.text,
          mode: 'offline',
          provenances: local.provenances,
          sources: local.sources,
          usedFallback: true,
          retryQuery: isTransient ? trimmed : undefined,
        },
      ]);
    } catch {
      const local = buildLocalHelpAnswer(trimmed, data, language, nowIso);
      setEngineMode('offline');
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${idBase}`,
          sender: 'assistant',
          text: local.text,
          mode: 'offline',
          provenances: local.provenances,
          sources: local.sources,
          usedFallback: true,
          retryQuery: trimmed,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuery(input);
  };

  // Clear the mobile floating GlassTabBar (~72px) and the Ramnagra replay bar when active on map routes.
  const bottomOffsetClass =
    isMapRoute && replayActive
      ? 'bottom-[196px] md:bottom-[176px]'
      : location.pathname === '/'
        ? 'bottom-5'
        : 'bottom-24 md:bottom-5';

  return (
    <>
      <AnimatePresence>
        {!chatOpen && (
          <motion.div
            key="chat-trigger"
            initial={{ opacity: 0, scale: 0.9, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 8 }}
            transition={springSnappy}
            className={`no-print fixed right-4 z-40 transition-[bottom] duration-200 ${bottomOffsetClass}`}
          >
            <GlassButton
              variant="glass"
              onClick={toggleChat}
              aria-label={t.chat.trigger}
              aria-expanded={chatOpen}
              aria-controls="aquagrid-chat-drawer"
              className="h-11 px-4 text-sm font-medium shadow-md"
            >
              <MessageCircle className="h-4 w-4 text-accent" aria-hidden="true" />
              <span className="hidden sm:inline">{t.chat.trigger}</span>
            </GlassButton>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {chatOpen && (
          <motion.aside
            key="chat-drawer"
            id="aquagrid-chat-drawer"
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label={t.chat.title}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.92, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 14 }}
            transition={springSmooth}
            style={{ transformOrigin: 'bottom right' }}
            className="no-print fixed bottom-4 right-4 z-50 flex h-[min(78dvh,580px)] w-[min(calc(100vw-2rem),410px)] flex-col overflow-hidden rounded-[var(--radius-xl)] border border-hairline bg-surface shadow-2xl focus:outline-none"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-hairline bg-surface-elevated px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <MessageCircle className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-text truncate">{t.chat.title}</h2>
                  <span
                    title={lastModel ?? undefined}
                    className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap ${
                      engineMode === 'claude'
                        ? 'border-status-restored/35 bg-status-restored-bg/70 text-status-restored'
                        : 'border-hairline bg-bg text-text-secondary'
                    }`}
                  >
                    {engineMode === 'claude' ? t.chat.modeClaude : t.chat.modeOffline}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-text-secondary truncate">
                  {t.chat.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={closeChat}
                aria-label={t.chat.close}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hairline bg-bg text-text-secondary hover:text-text active:scale-[0.95] transition-all cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Messages */}
            <div
              ref={listRef}
              aria-live="polite"
              aria-relevant="additions"
              className="flex-1 overflow-y-auto px-4 py-3 space-y-3 bg-bg"
            >
              <div className="rounded-[var(--radius-md)] border border-hairline bg-surface px-3.5 py-2.5 text-xs leading-relaxed text-text">
                {t.chat.welcome}
              </div>

              {messages.length === 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {t.chat.quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={isLoading}
                      onClick={() => void submitQuery(prompt)}
                      className="rounded-[var(--radius-md)] border border-hairline bg-surface px-2.5 py-1.5 text-left text-[11px] font-medium text-text hover:border-accent hover:text-accent active:scale-[0.98] disabled:opacity-60 transition-all cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              {messages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={springSnappy}
                  className={`flex flex-col ${
                    msg.sender === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[92%] rounded-[var(--radius-md)] px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.sender === 'user'
                        ? 'bg-accent text-white'
                        : 'border border-hairline bg-surface text-text'
                    }`}
                  >
                    <p className="whitespace-pre-line">{msg.text}</p>

                    {msg.sender === 'assistant' && msg.usedFallback && (
                      <p className="mt-1.5 text-[10px] text-text-secondary">
                        {msg.retryQuery ? t.chat.transientError : t.chat.fallbackNote}
                      </p>
                    )}

                    {msg.provenances && msg.provenances.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {msg.provenances.map((p) => (
                          <ProvenanceBadge key={p} provenance={p} language={language} />
                        ))}
                      </div>
                    )}

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-2 space-y-1.5 pt-2 border-t border-hairline">
                        {msg.sources.map((src) => (
                          <SourceCitation
                            key={`${msg.id}-${src.url}`}
                            source={src}
                            language={language}
                            compact
                          />
                        ))}
                      </div>
                    )}

                    {msg.retryQuery && (
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => void submitQuery(msg.retryQuery!, true)}
                        className="mt-2 inline-flex items-center gap-1 rounded-full border border-hairline bg-bg px-2.5 py-1 text-[10px] font-medium text-accent hover:border-accent cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>{t.chat.retry}</span>
                      </button>
                    )}
                  </div>
                </motion.div>
              ))}

              {isLoading && (
                <div className="flex items-start">
                  <div className="inline-flex items-center gap-2 rounded-[var(--radius-md)] border border-hairline bg-surface px-3.5 py-2 text-xs text-text-secondary">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
                    <span>{t.chat.thinking}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Persistent quick prompts after first turn */}
            {messages.length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto border-t border-hairline bg-surface px-3 py-1.5">
                {t.chat.quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void submitQuery(prompt)}
                    className="shrink-0 rounded-full border border-hairline bg-bg px-2.5 py-1 text-[10px] font-medium text-text-secondary hover:border-accent hover:text-text disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            {/* Input */}
            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-2 border-t border-hairline bg-surface px-3 py-2.5"
            >
              <input
                type="text"
                value={input}
                maxLength={1200}
                onChange={(e) => setInput(e.target.value)}
                placeholder={t.chat.placeholder}
                aria-label={t.chat.placeholder}
                className="h-9 flex-1 min-w-0 rounded-full border border-hairline bg-bg px-3.5 text-xs text-text placeholder:text-text-secondary focus:border-accent"
              />
              <GlassButton
                type="submit"
                variant="primary"
                size="icon"
                disabled={!input.trim() || isLoading}
                aria-label={t.chat.send}
                className="h-9 w-9"
              >
                {isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </GlassButton>
            </form>

            {/* Persistent safety footnote */}
            <div className="border-t border-hairline bg-surface px-3.5 py-1.5 text-[10px] leading-snug text-text-secondary">
              {t.chat.footnote}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}
