import { useMemo } from 'react';
import { Clock, ShieldAlert } from 'lucide-react';
import { useAppStore } from '../../app/store';
import { AnimatedNumber } from '../../components/ui/AnimatedNumber';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { simulateRecoveryTimeline } from '../../engine';
import { getDictionary } from '../../i18n';
import { formatNumber } from '../../utils/format';

export function RecoveryTimelinePanel() {
  const data = useAppStore((s) => s.data);
  const language = useAppStore((s) => s.language);
  const referenceNowIso = useAppStore((s) => s.referenceNowIso);
  const scenario = useAppStore((s) => s.scenario);
  const repairHoursOverride = useAppStore((s) => s.repairHoursOverride);
  const setRepairHoursOverride = useAppStore((s) => s.setRepairHoursOverride);

  const t = getDictionary(language);
  const nowIso = referenceNowIso ?? new Date().toISOString();

  const timeline = useMemo(() => {
    if (!data) return null;
    return simulateRecoveryTimeline(data, scenario, nowIso, repairHoursOverride);
  }, [data, scenario, nowIso, repairHoursOverride]);

  if (!data || !timeline) return null;

  const scaleMax = Math.max(timeline.overallMaxHours, 1);

  return (
    <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Clock className="h-4.5 w-4.5 text-status-simulated" aria-hidden="true" />
            <h2 className="text-base sm:text-lg font-semibold text-text">
              {t.recovery.heading}
            </h2>
            <span className="rounded-md border border-status-simulated/40 bg-status-simulated-bg px-1.5 py-0.5 text-[10px] font-semibold text-status-simulated">
              {t.recovery.simulatedTag}
            </span>
          </div>
          <p className="text-xs text-text-secondary leading-relaxed">
            {t.recovery.subtitle}
          </p>
        </div>
        <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} showIcon />
      </div>

      {/* Adjustable repair hours slider */}
      <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <label htmlFor="recovery-repair-slider" className="font-medium text-text">
            {t.recovery.repairSlider}
          </label>
          <span className="font-semibold tabular-nums text-accent">
            {formatNumber(repairHoursOverride, language)} {t.recovery.hoursUnit}
          </span>
        </div>
        <input
          id="recovery-repair-slider"
          type="range"
          min={1}
          max={48}
          step={1}
          value={repairHoursOverride}
          onChange={(e) => setRepairHoursOverride(Number(e.target.value))}
          className="w-full accent-accent cursor-pointer"
        />
      </div>

      {!timeline.hasActiveDisruption ? (
        <div className="rounded-[var(--radius-md)] border border-dashed border-hairline bg-bg p-5 text-xs text-text-secondary text-center">
          {t.recovery.empty}
        </div>
      ) : (
        <>
          {/* Summary window KPIs */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
              <p className="text-[11px] text-text-secondary">{t.recovery.earliest}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-status-restored">
                <AnimatedNumber
                  value={timeline.overallMinHours}
                  language={language}
                  maxDecimals={1}
                />
                <span className="text-xs font-normal ml-0.5">{t.recovery.hoursUnit}</span>
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
              <p className="text-[11px] text-text-secondary">{t.recovery.expected}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-accent">
                <AnimatedNumber
                  value={timeline.overallExpectedHours}
                  language={language}
                  maxDecimals={1}
                />
                <span className="text-xs font-normal ml-0.5">{t.recovery.hoursUnit}</span>
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
              <p className="text-[11px] text-text-secondary">{t.recovery.tailEnd}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-status-unconfirmed">
                <AnimatedNumber
                  value={timeline.overallMaxHours}
                  language={language}
                  maxDecimals={1}
                />
                <span className="text-xs font-normal ml-0.5">{t.recovery.hoursUnit}</span>
              </p>
            </div>
          </div>

          {/* 4 hydraulic milestone horizontal bars */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                {t.recovery.stagesHeading}
              </h3>
              <span className="text-[11px] text-text-secondary">
                {t.alerts.confidenceLevels[timeline.confidenceBand]}
              </span>
            </div>
            <div className="space-y-2.5">
              {timeline.milestones.map((ms) => {
                const leftPct = Math.min(96, (ms.startHours / scaleMax) * 100);
                const expectedWidthPct = Math.max(
                  3,
                  ((ms.expectedHours - ms.startHours) / scaleMax) * 100,
                );
                const maxWidthPct = Math.max(
                  expectedWidthPct,
                  ((ms.endHours - ms.startHours) / scaleMax) * 100,
                );
                return (
                  <div
                    key={ms.stage}
                    className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-text">
                        {ms.order}. {ms.label[language]}
                      </span>
                      <span className="tabular-nums text-text-secondary">
                        +{formatNumber(ms.startHours, language, 1)} →{' '}
                        <strong className="text-text">
                          {formatNumber(ms.expectedHours, language, 1)}
                          {t.recovery.hoursUnit}
                        </strong>{' '}
                        (max {formatNumber(ms.endHours, language, 1)}
                        {t.recovery.hoursUnit})
                      </span>
                    </div>
                    <div className="relative h-2.5 w-full rounded-full bg-surface overflow-hidden">
                      <div
                        className="absolute top-0 bottom-0 rounded-full bg-status-simulated/30"
                        style={{
                          left: `${leftPct}%`,
                          width: `${Math.min(100 - leftPct, maxWidthPct)}%`,
                        }}
                      />
                      <div
                        className="absolute top-0 bottom-0 rounded-full bg-status-simulated"
                        style={{
                          left: `${leftPct}%`,
                          width: `${Math.min(100 - leftPct, expectedWidthPct)}%`,
                        }}
                      />
                    </div>
                    <p className="text-[11px] text-text-secondary leading-snug">
                      {ms.detail[language]}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Per-zone restoration window table */}
          {timeline.zoneWindows.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                {t.recovery.zonesHeading} ({formatNumber(timeline.zoneWindows.length, language)})
              </h3>
              <div className="max-h-60 overflow-auto rounded-[var(--radius-md)] border border-hairline bg-bg">
                <table className="w-full min-w-[480px] border-collapse text-xs">
                  <thead className="sticky top-0 bg-surface border-b border-hairline text-left text-[11px] text-text-secondary">
                    <tr>
                      <th className="px-3 py-2 font-medium">{t.recovery.colZone}</th>
                      <th className="px-3 py-2 font-medium">{t.recovery.colTank}</th>
                      <th className="px-2 py-2 text-right font-medium">{t.recovery.colMin}</th>
                      <th className="px-2 py-2 text-right font-medium">{t.recovery.colExpected}</th>
                      <th className="px-2 py-2 text-right font-medium">{t.recovery.colMax}</th>
                      <th className="px-3 py-2 text-right font-medium">{t.recovery.colBand}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {timeline.zoneWindows.map((w) => (
                      <tr key={w.zoneId}>
                        <td className="px-3 py-2 font-medium text-text">
                          <span>{w.zoneName[language]}</span>
                          {w.isTailEnd && (
                            <span className="ml-1.5 rounded border border-status-unconfirmed/35 bg-status-unconfirmed-bg px-1 py-0.5 text-[9px] font-medium text-status-unconfirmed">
                              {t.recovery.tailEndTag}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-text-secondary">{w.tankName[language]}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-text-secondary">
                          {formatNumber(w.minHours, language, 1)}
                          {t.recovery.hoursUnit}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums font-semibold text-text">
                          {formatNumber(w.expectedHours, language, 1)}
                          {t.recovery.hoursUnit}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums text-status-unconfirmed">
                          {formatNumber(w.maxHours, language, 1)}
                          {t.recovery.hoursUnit}
                        </td>
                        <td className="px-3 py-2 text-right text-[10px] text-text-secondary">
                          {t.alerts.confidenceLevels[w.confidenceBand]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      <div className="flex items-start gap-2 rounded-[var(--radius-md)] border border-status-unconfirmed/30 bg-status-unconfirmed-bg/50 p-3 text-[11px] text-text-secondary leading-snug">
        <ShieldAlert
          className="h-4 w-4 shrink-0 text-status-unconfirmed mt-0.5"
          aria-hidden="true"
        />
        <span>{timeline.disclaimer[language]}</span>
      </div>
    </section>
  );
}
