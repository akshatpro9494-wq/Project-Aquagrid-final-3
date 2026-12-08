import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, History, Pause, Play, X } from 'lucide-react';
import type { ReplayFrame } from '../../engine';
import { AnimatedNumber } from '../../components/ui/AnimatedNumber';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { SourceCitation } from '../../components/ui/SourceCitation';
import { ReactiveGlassSurface } from '../../components/ui/useReactiveGlass';
import { getDictionary, type Language } from '../../i18n';
import { narrativeTransition, springSmooth, springSnappy } from '../../styles/motion';
import { formatDateTime, formatLitres } from '../../utils/format';

type PlaybackSpeed = 1 | 1.5 | 2;
const SPEED_OPTIONS: readonly PlaybackSpeed[] = [1, 1.5, 2];
const BASE_STEP_INTERVAL_MS = 3200;

interface ReplayBarProps {
  frames: readonly ReplayFrame[];
  activeIndex: number;
  language: Language;
  sidebarExpanded: boolean;
  inspectorOpen: boolean;
  onSelectIndex: (index: number) => void;
  onClose: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return true;
  if (tag === 'INPUT') {
    const input = target as HTMLInputElement;
    return input.type !== 'range' && input.type !== 'button';
  }
  return false;
}

/**
 * Toggleable floating liquid-glass timeline player strictly covering the documented
 * 25–27 September 2026 Ramnagra rising-main crisis (3 steps — never invents 28 Sep data).
 * Supports automated play/pause, playback speed (1x / 1.5x / 2x), scrubber, and
 * keyboard shortcuts (Space play/pause, ArrowLeft/ArrowRight step, Escape close).
 */
export function ReplayBar({
  frames,
  activeIndex,
  language,
  sidebarExpanded,
  inspectorOpen,
  onSelectIndex,
  onClose,
}: ReplayBarProps) {
  const t = getDictionary(language);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);

  const maxIndex = Math.max(0, frames.length - 1);
  const frame = frames[activeIndex] ?? frames[0];

  const handleTogglePlay = useCallback(() => {
    if (frames.length <= 1) return;
    setIsPlaying((prev) => {
      if (!prev && activeIndex >= maxIndex) {
        onSelectIndex(0);
      }
      return !prev;
    });
  }, [activeIndex, frames.length, maxIndex, onSelectIndex]);

  const handleCycleSpeed = () => {
    setSpeed((prev) => {
      const idx = SPEED_OPTIONS.indexOf(prev);
      return SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    });
  };

  const handleManualStep = useCallback(
    (nextIndex: number) => {
      setIsPlaying(false);
      onSelectIndex(Math.max(0, Math.min(maxIndex, nextIndex)));
    },
    [maxIndex, onSelectIndex],
  );

  // Automated playback timer strictly bounded to the 3 documented frames
  useEffect(() => {
    if (!isPlaying || frames.length <= 1) return;

    const tickMs = Math.round(BASE_STEP_INTERVAL_MS / speed);
    const id = window.setTimeout(() => {
      if (activeIndex < maxIndex) {
        onSelectIndex(activeIndex + 1);
      } else {
        setIsPlaying(false);
      }
    }, tickMs);

    return () => window.clearTimeout(id);
  }, [isPlaying, speed, activeIndex, maxIndex, frames.length, onSelectIndex]);

  // Pause automated playback when browser tab becomes hidden
  useEffect(() => {
    if (!isPlaying) return;
    const onVisibility = () => {
      if (document.hidden) setIsPlaying(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [isPlaying]);

  // Keyboard shortcuts while replay bar is mounted
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(e.target)) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        setIsPlaying(false);
        onClose();
        return;
      }

      if (e.key === ' ' || e.code === 'Space') {
        // Don't hijack Space when user is activating a button directly
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        handleTogglePlay();
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleManualStep(activeIndex - 1);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleManualStep(activeIndex + 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, handleManualStep, handleTogglePlay, onClose]);

  if (!frame) return null;

  const progressRatio = maxIndex > 0 ? activeIndex / maxIndex : 1;
  const affectedTankCount =
    frame.phase === 'announcement'
      ? frame.referencedTankIds.length
      : frame.cascade.totals.affectedTankCount;

  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 24 }}
      transition={springSmooth}
      role="region"
      aria-label={t.map.replay.heading}
      className={`fixed bottom-[82px] left-3 right-3 z-20 transition-[left,right] duration-200 md:bottom-4 ${
        sidebarExpanded ? 'md:left-[288px]' : 'md:left-[104px]'
      } ${inspectorOpen ? 'md:right-[396px]' : 'md:right-20'}`}
    >
      <ReactiveGlassSurface className="mx-auto max-w-3xl rounded-2xl p-3 sm:p-4 text-text">
        {/* Header & transport controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <History className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold truncate">{t.map.replay.heading}</span>
            <ProvenanceBadge provenance="VERIFIED_PUBLIC" language={language} />
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={isPlaying ? t.map.replay.pause : t.map.replay.play}
              aria-pressed={isPlaying}
              className={`flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                isPlaying
                  ? 'bg-accent text-white'
                  : 'border border-hairline bg-bg/75 text-text hover:border-accent'
              }`}
            >
              {isPlaying ? (
                <Pause className="h-3 w-3 shrink-0" aria-hidden="true" />
              ) : (
                <Play className="h-3 w-3 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {isPlaying ? t.map.replay.pause : t.map.replay.play}
              </span>
            </button>

            <button
              type="button"
              onClick={handleCycleSpeed}
              aria-label={`${t.map.replay.speed}: ${speed}x`}
              title={t.map.replay.speed}
              className="flex h-7 min-w-[38px] items-center justify-center rounded-full border border-hairline bg-bg/70 px-2 text-[11px] font-medium tabular-nums text-text-secondary hover:text-text cursor-pointer"
            >
              {speed}×
            </button>

            <button
              type="button"
              onClick={() => handleManualStep(activeIndex - 1)}
              disabled={activeIndex <= 0}
              aria-label={t.map.replay.prev}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-hairline bg-bg/70 text-text disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleManualStep(activeIndex + 1)}
              disabled={activeIndex >= maxIndex}
              aria-label={t.map.replay.next}
              className="flex h-7 w-7 items-center justify-center rounded-full border border-hairline bg-bg/70 text-text disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                onClose();
              }}
              aria-label={t.map.replay.close}
              className="ml-0.5 flex h-7 w-7 items-center justify-center rounded-full border border-hairline bg-bg/70 text-text-secondary hover:text-text cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Clickable progress scrubber */}
        <div className="relative mt-2.5 flex h-4 items-center">
          <div className="h-1 w-full overflow-hidden rounded-full bg-hairline">
            <motion.div
              className="h-full w-full origin-left rounded-full bg-accent"
              initial={false}
              animate={{ scaleX: progressRatio }}
              transition={springSnappy}
            />
          </div>
          <input
            type="range"
            min={0}
            max={maxIndex}
            step={1}
            value={activeIndex}
            onChange={(e) => handleManualStep(Number(e.target.value))}
            aria-label={t.map.replay.scrubber}
            aria-valuetext={frame.title[language]}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
          {/* Step dots on track */}
          <div className="pointer-events-none absolute inset-x-0 flex items-center justify-between">
            {frames.map((f, idx) => (
              <span
                key={f.id}
                className={`h-2.5 w-2.5 rounded-full border transition-transform duration-150 ${
                  idx <= activeIndex
                    ? 'scale-100 border-bg bg-accent'
                    : 'scale-90 border-hairline bg-surface'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Shared-element step pills */}
        <div
          className="mt-1.5 grid grid-cols-3 gap-1.5"
          role="group"
          aria-label={t.map.replay.heading}
        >
          {frames.map((f, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleManualStep(idx)}
                className={`relative rounded-xl px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer truncate ${
                  isActive
                    ? 'text-white'
                    : 'border border-hairline bg-bg/65 text-text-secondary hover:text-text'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="replay-step-pill"
                    transition={springSnappy}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl bg-accent shadow-xs"
                  />
                )}
                <span className="relative z-10 truncate">
                  {t.map.replay.steps[idx] ?? f.title[language]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Cross-fading bilingual narrative caption & modeled estimates */}
        <div className="mt-2.5 space-y-2" aria-live="polite" aria-atomic="true">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${frame.id}-${language}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={narrativeTransition}
              className="space-y-1.5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-xs font-semibold text-text">{frame.title[language]}</p>
                <span className="text-[11px] text-text-secondary tabular-nums">
                  {formatDateTime(frame.timestamp, language)}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-text-secondary">
                {frame.caption[language]}
              </p>
            </motion.div>
          </AnimatePresence>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] pt-1">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="text-text-secondary">{t.map.replay.affectedTanks}:</span>
              <strong className="text-text">
                <AnimatedNumber value={affectedTankCount} language={language} />
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="text-text-secondary">{t.map.replay.estPopulation}:</span>
              <strong className="text-text">
                <AnimatedNumber
                  value={frame.affectedPopulationEstimate.value}
                  language={language}
                />
              </strong>
              <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span className="text-text-secondary">{t.map.replay.recommendedSupply}:</span>
              <strong className="text-text">
                <AnimatedNumber
                  value={frame.recommendedAllocation.totalAllocatedL}
                  language={language}
                  format={(v) => formatLitres(v, language)}
                />
              </strong>
              <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-hairline">
            <div className="flex flex-wrap gap-3">
              {frame.sources.map((src) => (
                <SourceCitation key={src.url} source={src} language={language} compact />
              ))}
            </div>
            <span className="hidden md:inline text-[10px] text-text-secondary">
              {t.map.replay.shortcutsHint}
            </span>
          </div>
        </div>
      </ReactiveGlassSurface>
    </motion.div>
  );
}
