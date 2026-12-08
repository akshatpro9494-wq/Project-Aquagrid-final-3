import { useMemo, useState } from 'react';
import { ChevronDown, Layers } from 'lucide-react';
import { useAppStore } from '../../app/store';
import { AnimatedNumber } from '../../components/ui/AnimatedNumber';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import {
  getSyntheticDemoReports,
  groupCitizenReports,
  type ClusterConfidenceHint,
  type ClusterableReport,
} from '../../engine';
import { getDictionary } from '../../i18n';
import { formatDateTime, formatNumber } from '../../utils/format';

const CONF_HINT_STYLE: Record<ClusterConfidenceHint, string> = {
  hotspot: 'border-status-reported/35 bg-status-reported-bg text-status-reported',
  corroborated: 'border-status-unconfirmed/35 bg-status-unconfirmed-bg text-status-unconfirmed',
  single: 'border-hairline bg-bg text-text-secondary',
};

export function ReportClustersPanel() {
  const data = useAppStore((s) => s.data);
  const language = useAppStore((s) => s.language);
  const referenceNowIso = useAppStore((s) => s.referenceNowIso);
  const citizenReports = useAppStore((s) => s.citizenReports);
  const includeSyntheticReports = useAppStore((s) => s.includeSyntheticReports);
  const setIncludeSyntheticReports = useAppStore((s) => s.setIncludeSyntheticReports);

  const [windowHours, setWindowHours] = useState<'12' | '24' | '48'>('24');
  const [expandedClusterId, setExpandedClusterId] = useState<string | null>(null);

  const t = getDictionary(language);
  const nowIso = referenceNowIso ?? new Date().toISOString();

  const summary = useMemo(() => {
    if (!data) return null;
    const combined: ClusterableReport[] = [
      ...citizenReports,
      ...(includeSyntheticReports ? getSyntheticDemoReports(nowIso, data.zones) : []),
    ];
    return groupCitizenReports(combined, data.zones, Number(windowHours));
  }, [data, citizenReports, includeSyntheticReports, nowIso, windowHours]);

  if (!data || !summary) return null;

  return (
    <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="h-4.5 w-4.5 text-accent" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-text">{t.clusters.heading}</h2>
            <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
          </div>
          <p className="text-xs text-text-secondary max-w-2xl leading-relaxed">
            {t.clusters.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedControl<'12' | '24' | '48'>
            value={windowHours}
            onChange={setWindowHours}
            ariaLabel={t.clusters.windowLabel}
            size="sm"
            options={[
              { value: '12', label: `12${t.clusters.hoursShort}` },
              { value: '24', label: `24${t.clusters.hoursShort}` },
              { value: '48', label: `48${t.clusters.hoursShort}` },
            ]}
          />
        </div>
      </div>

      {/* Explicit opt-in synthetic demo preview toggle */}
      <label className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-hairline bg-bg px-3.5 py-2.5 text-xs cursor-pointer">
        <div className="space-y-0.5 min-w-0">
          <span className="font-medium text-text block">{t.clusters.includeSynthetic}</span>
          <span className="text-[11px] text-text-secondary block">
            {t.clusters.syntheticWarning}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <ProvenanceBadge provenance="SYNTHETIC" language={language} />
          <input
            type="checkbox"
            checked={includeSyntheticReports}
            onChange={(e) => setIncludeSyntheticReports(e.target.checked)}
            className="h-4 w-4 accent-accent cursor-pointer"
          />
        </div>
      </label>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
          <p className="text-[11px] text-text-secondary">{t.clusters.kpiReports}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-text">
            <AnimatedNumber value={summary.totalReports} language={language} />
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
          <p className="text-[11px] text-text-secondary">{t.clusters.kpiClusters}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-text">
            <AnimatedNumber value={summary.clusterCount} language={language} />
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
          <p className="text-[11px] text-text-secondary">{t.clusters.kpiCollapsed}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-accent">
            <AnimatedNumber value={summary.duplicatesCollapsed} language={language} />
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
          <p className="text-[11px] text-text-secondary">{t.clusters.kpiHotspots}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-status-reported">
            <AnimatedNumber value={summary.hotspotCount} language={language} />
          </p>
        </div>
      </div>

      {summary.clusters.length === 0 ? (
        <div className="rounded-[var(--radius-lg)] border border-dashed border-hairline bg-bg p-6 text-center text-xs text-text-secondary leading-relaxed">
          {t.clusters.empty}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {summary.clusters.map((cluster) => {
            const isOpen = expandedClusterId === cluster.clusterId;
            return (
              <article
                key={cluster.clusterId}
                className="rounded-[var(--radius-lg)] border border-hairline bg-bg p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-text truncate">
                      {cluster.zoneName[language]}
                    </h3>
                    <p className="text-xs text-text-secondary">
                      {t.report.categories[cluster.category]} ·{' '}
                      {t.report.severities[String(cluster.maxSeverity) as '1' | '2' | '3']}
                    </p>
                  </div>
                  <span
                    className={`rounded-[var(--radius-pill)] border px-2.5 py-0.5 text-[10px] font-semibold tabular-nums shrink-0 ${
                      CONF_HINT_STYLE[cluster.confidenceHint]
                    }`}
                  >
                    {formatNumber(cluster.reportCount, language)}{' '}
                    {cluster.reportCount === 1 ? t.clusters.reportUnit : t.clusters.reportsUnit}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                      CONF_HINT_STYLE[cluster.confidenceHint]
                    }`}
                  >
                    {t.clusters.confidence[cluster.confidenceHint]}
                  </span>
                  {cluster.provenances.map((p) => (
                    <ProvenanceBadge key={p} provenance={p} language={language} />
                  ))}
                  <span className="ml-auto text-[10px] text-text-secondary tabular-nums">
                    {t.clusters.spanLabel}: {formatNumber(cluster.spanHours, language, 1)}
                    {t.clusters.hoursShort}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-hairline text-[11px]">
                  <span className="text-text-secondary tabular-nums">
                    {formatDateTime(cluster.latestReportedAt, language)}
                  </span>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpandedClusterId(isOpen ? null : cluster.clusterId)
                    }
                    className="inline-flex items-center gap-1 font-medium text-accent hover:underline cursor-pointer"
                  >
                    <span>{isOpen ? t.clusters.hideMembers : t.clusters.showMembers}</span>
                    <ChevronDown
                      className={`h-3 w-3 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                {isOpen && (
                  <ul className="space-y-1.5 pt-1">
                    {cluster.members.map((m) => (
                      <li
                        key={m.id}
                        className="rounded-[var(--radius-sm)] border border-hairline bg-surface p-2 text-[11px] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-text-secondary tabular-nums">
                            {formatDateTime(m.createdAt, language)}
                          </span>
                          <ProvenanceBadge provenance={m.provenance} language={language} />
                        </div>
                        {m.note && (
                          <p className="text-text leading-snug break-words">{m.note}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
