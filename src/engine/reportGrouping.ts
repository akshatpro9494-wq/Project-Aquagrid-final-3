import type { LocalizedText, Zone } from '../data/types';
import type { CitizenReportCategory, CitizenReportSeverity } from './reports';

export type ClusterReportProvenance = 'USER_ENTERED' | 'SYNTHETIC';

export interface ClusterableReport {
  id: string;
  zoneId: string;
  category: CitizenReportCategory;
  severity: CitizenReportSeverity;
  note: string;
  uid?: string;
  createdAt: string;
  provenance: ClusterReportProvenance;
}

export type ClusterConfidenceHint = 'single' | 'corroborated' | 'hotspot';

export interface ReportClusterMember {
  id: string;
  severity: CitizenReportSeverity;
  note: string;
  createdAt: string;
  provenance: ClusterReportProvenance;
  uid?: string;
}

export interface ReportCluster {
  clusterId: string;
  zoneId: string;
  zoneName: LocalizedText;
  category: CitizenReportCategory;
  reportCount: number;
  maxSeverity: CitizenReportSeverity;
  firstReportedAt: string;
  latestReportedAt: string;
  spanHours: number;
  memberReportIds: string[];
  members: ReportClusterMember[];
  confidenceHint: ClusterConfidenceHint;
  provenances: ClusterReportProvenance[];
  includesSynthetic: boolean;
  windowHours: number;
  provenance: 'MODEL_OUTPUT';
}

export interface ReportGroupingSummary {
  totalReports: number;
  clusterCount: number;
  duplicatesCollapsed: number;
  hotspotCount: number;
  corroboratedCount: number;
  userReportCount: number;
  syntheticReportCount: number;
  windowHours: number;
  clusters: ReportCluster[];
  clustersByZone: Record<string, ReportCluster[]>;
  provenance: 'MODEL_OUTPUT';
}

const HOUR_MS = 3_600_000;

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toEpochMs(value: Date | number | string): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function deriveConfidenceHint(count: number, maxSeverity: CitizenReportSeverity): ClusterConfidenceHint {
  if (count >= 4 || (count >= 3 && maxSeverity === 3)) {
    return 'hotspot';
  }
  if (count >= 2) {
    return 'corroborated';
  }
  return 'single';
}

/**
 * Group duplicate or corroborating citizen reports that share the same
 * `(zoneId, category)` within a rolling `windowHours` gap (default 24h).
 * Completely pure and deterministic — never silently merges distinct provenances
 * without recording them explicitly on `cluster.provenances`.
 */
export function groupCitizenReports(
  reports: readonly ClusterableReport[],
  zones: readonly Zone[],
  windowHours = 24,
): ReportGroupingSummary {
  const safeWindowHours =
    Number.isFinite(windowHours) && windowHours > 0 ? Math.min(168, windowHours) : 24;
  const windowMs = safeWindowHours * HOUR_MS;

  const zoneById = new Map<string, Zone>();
  for (const z of zones) {
    zoneById.set(z.id, z);
  }

  // Bucket by zoneId + category
  const buckets = new Map<string, Array<{ report: ClusterableReport; ms: number }>>();
  let userReportCount = 0;
  let syntheticReportCount = 0;

  for (const report of reports) {
    const ms = toEpochMs(report.createdAt);
    if (report.provenance === 'SYNTHETIC') {
      syntheticReportCount += 1;
    } else {
      userReportCount += 1;
    }
    const key = `${report.zoneId}::${report.category}`;
    const list = buckets.get(key) ?? [];
    list.push({ report, ms });
    buckets.set(key, list);
  }

  const clusters: ReportCluster[] = [];
  const sortedKeys = Array.from(buckets.keys()).sort(compareAscii);

  for (const key of sortedKeys) {
    const items = buckets.get(key)!;
    // Sort chronologically ascending, tie-breaking deterministically by report id.
    items.sort((a, b) => a.ms - b.ms || compareAscii(a.report.id, b.report.id));

    const groups: Array<Array<{ report: ClusterableReport; ms: number }>> = [];
    for (const item of items) {
      const current = groups[groups.length - 1];
      if (!current) {
        groups.push([item]);
        continue;
      }
      const anchor = current[current.length - 1];
      if (item.ms - anchor.ms <= windowMs) {
        current.push(item);
      } else {
        groups.push([item]);
      }
    }

    groups.forEach((group, idx) => {
      const first = group[0];
      const latest = group[group.length - 1];
      const zoneId = first.report.zoneId;
      const category = first.report.category;
      const zone = zoneById.get(zoneId);
      const zoneName: LocalizedText = zone
        ? zone.name
        : { en: zoneId, hi: zoneId };

      let maxSeverity: CitizenReportSeverity = 1;
      const provSet = new Set<ClusterReportProvenance>();
      for (const entry of group) {
        if (entry.report.severity > maxSeverity) {
          maxSeverity = entry.report.severity;
        }
        provSet.add(entry.report.provenance);
      }

      const provenances = Array.from(provSet).sort(compareAscii) as ClusterReportProvenance[];
      const membersNewestFirst = group
        .slice()
        .sort((a, b) => b.ms - a.ms || compareAscii(a.report.id, b.report.id))
        .map((entry) => ({
          id: entry.report.id,
          severity: entry.report.severity,
          note: entry.report.note,
          createdAt: new Date(entry.ms).toISOString(),
          provenance: entry.report.provenance,
          ...(entry.report.uid ? { uid: entry.report.uid } : {}),
        }));

      const spanHours = Math.round(((latest.ms - first.ms) / HOUR_MS) * 10) / 10;

      clusters.push({
        clusterId: `clu-${zoneId}-${category}-${first.ms}-${idx + 1}`,
        zoneId,
        zoneName,
        category,
        reportCount: group.length,
        maxSeverity,
        firstReportedAt: new Date(first.ms).toISOString(),
        latestReportedAt: new Date(latest.ms).toISOString(),
        spanHours,
        memberReportIds: membersNewestFirst.map((m) => m.id),
        members: membersNewestFirst,
        confidenceHint: deriveConfidenceHint(group.length, maxSeverity),
        provenances,
        includesSynthetic: provSet.has('SYNTHETIC'),
        windowHours: safeWindowHours,
        provenance: 'MODEL_OUTPUT',
      });
    });
  }

  // Sort clusters: highest count, then maxSeverity, then latestReportedAt desc, then clusterId asc
  clusters.sort((a, b) => {
    if (b.reportCount !== a.reportCount) return b.reportCount - a.reportCount;
    if (b.maxSeverity !== a.maxSeverity) return b.maxSeverity - a.maxSeverity;
    const latestDiff = Date.parse(b.latestReportedAt) - Date.parse(a.latestReportedAt);
    if (latestDiff !== 0) return latestDiff;
    return compareAscii(a.clusterId, b.clusterId);
  });

  const clustersByZone: Record<string, ReportCluster[]> = {};
  for (const cluster of clusters) {
    const existing = clustersByZone[cluster.zoneId];
    if (existing) {
      existing.push(cluster);
    } else {
      clustersByZone[cluster.zoneId] = [cluster];
    }
  }

  const totalReports = reports.length;
  const clusterCount = clusters.length;
  const duplicatesCollapsed = Math.max(0, totalReports - clusterCount);
  const hotspotCount = clusters.filter((c) => c.confidenceHint === 'hotspot').length;
  const corroboratedCount = clusters.filter((c) => c.confidenceHint === 'corroborated').length;

  return {
    totalReports,
    clusterCount,
    duplicatesCollapsed,
    hotspotCount,
    corroboratedCount,
    userReportCount,
    syntheticReportCount,
    windowHours: safeWindowHours,
    clusters,
    clustersByZone,
    provenance: 'MODEL_OUTPUT',
  };
}

/**
 * Deterministic synthetic demonstration reports strictly tagged `SYNTHETIC`
 * for previewing the Admin duplicate-report clustering console when no local
 * citizen reports have been submitted yet. Never silently mixed with `USER_ENTERED`.
 */
export function getSyntheticDemoReports(
  now: Date | number | string,
  zones: readonly Zone[],
): ClusterableReport[] {
  const baseMs = toEpochMs(now);
  const pickZone = (preferred: string, fallbackIndex: number): string => {
    if (zones.some((z) => z.id === preferred)) return preferred;
    return zones[fallbackIndex % Math.max(1, zones.length)]?.id ?? preferred;
  };

  const ranjhiZone = pickZone('zone-ranjhi', 0);
  const sadarZone = pickZone('zone-sadar', 1);
  const adhartalZone = pickZone('zone-adhartal', 2);
  const garhaZone = pickZone('zone-garha', 3);

  const hoursAgo = (h: number) => new Date(baseMs - h * HOUR_MS).toISOString();

  return [
    {
      id: 'syn-demo-01',
      zoneId: ranjhiZone,
      category: 'no_supply',
      severity: 3,
      note: 'Demo sample: morning tap line dry since 06:00 near main overhead tank.',
      createdAt: hoursAgo(2),
      provenance: 'SYNTHETIC',
    },
    {
      id: 'syn-demo-02',
      zoneId: ranjhiZone,
      category: 'no_supply',
      severity: 3,
      note: 'Demo sample: adjacent lane also did not receive morning cycle.',
      createdAt: hoursAgo(3.5),
      provenance: 'SYNTHETIC',
    },
    {
      id: 'syn-demo-03',
      zoneId: ranjhiZone,
      category: 'no_supply',
      severity: 2,
      note: 'Demo sample: only air pressure in household tap during scheduled slot.',
      createdAt: hoursAgo(5),
      provenance: 'SYNTHETIC',
    },
    {
      id: 'syn-demo-04',
      zoneId: ranjhiZone,
      category: 'no_supply',
      severity: 3,
      note: 'Demo sample: second consecutive missed cycle reported in tail-end block.',
      createdAt: hoursAgo(9),
      provenance: 'SYNTHETIC',
    },
    {
      id: 'syn-demo-05',
      zoneId: sadarZone,
      category: 'tanker_needed',
      severity: 3,
      note: 'Demo sample: cantonment border lane requesting scheduled tanker drop.',
      createdAt: hoursAgo(4),
      provenance: 'SYNTHETIC',
    },
    {
      id: 'syn-demo-06',
      zoneId: sadarZone,
      category: 'tanker_needed',
      severity: 2,
      note: 'Demo sample: multiple senior-citizen households low on stored reserve.',
      createdAt: hoursAgo(7.5),
      provenance: 'SYNTHETIC',
    },
    {
      id: 'syn-demo-07',
      zoneId: adhartalZone,
      category: 'low_pressure',
      severity: 2,
      note: 'Demo sample: trickle pressure lasting under 15 minutes.',
      createdAt: hoursAgo(6),
      provenance: 'SYNTHETIC',
    },
    {
      id: 'syn-demo-08',
      zoneId: adhartalZone,
      category: 'low_pressure',
      severity: 2,
      note: 'Demo sample: pressure insufficient for upper-floor storage.',
      createdAt: hoursAgo(11),
      provenance: 'SYNTHETIC',
    },
    {
      id: 'syn-demo-09',
      zoneId: garhaZone,
      category: 'pipeline_leak',
      severity: 2,
      note: 'Demo sample: minor valve seepage observed near junction road.',
      createdAt: hoursAgo(14),
      provenance: 'SYNTHETIC',
    },
  ];
}
