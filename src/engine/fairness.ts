import type { LocalizedText, Zone } from '../data/types';
import type { AllocationResult, AllocationStrategy } from './allocation';

export interface StrategyFairnessMetrics {
  strategy: AllocationStrategy;
  affectedZoneCount: number;
  servedZoneCount: number;
  giniCoefficient: number;
  minLitresPerPerson: number;
  medianLitresPerPerson: number;
  meanLitresPerPerson: number;
  maxLitresPerPerson: number;
  /** Percentage `0..100` of affected zones (`population > 0`) receiving at least 1 trip. */
  zoneCoverageRate: number;
  highVulnerabilityZoneCount: number;
  highVulnerabilityServedCount: number;
  /** Percentage `0..100` of affected zones with `vulnerability > 1` receiving at least 1 trip. */
  highVulnerabilityCoverageRate: number;
  essentialServiceZoneCount: number;
  essentialServiceServedCount: number;
  /** Percentage `0..100` of affected zones with `essentialService > 1` receiving at least 1 trip. */
  essentialServiceCoverageRate: number;
  totalAffectedPopulation: number;
  servedPopulation: number;
  unservedAffectedPopulation: number;
  totalAllocatedL: number;
  totalUnmetDemandL: number;
  provenance: 'MODEL_OUTPUT';
}

export interface FairnessDeltas {
  /** `needWeighted.gini - nearestFirst.gini` (negative = more equal under need-weighted). */
  giniDelta: number;
  zoneCoverageRateDelta: number;
  highVulnerabilityCoverageRateDelta: number;
  essentialServiceCoverageRateDelta: number;
  /** `needWeighted.unserved - nearestFirst.unserved` (negative = fewer unserved people). */
  unservedPopulationDelta: number;
  minLitresPerPersonDelta: number;
  medianLitresPerPersonDelta: number;
  meanLitresPerPersonDelta: number;
  maxLitresPerPersonDelta: number;
  provenance: 'MODEL_OUTPUT';
}

export type FairnessInsightKey =
  | 'gini_improvement'
  | 'gini_parity'
  | 'gini_higher'
  | 'zone_coverage_gain'
  | 'high_vuln_coverage_gain'
  | 'essential_service_coverage_gain'
  | 'unserved_population_reduction'
  | 'zero_supply'
  | 'missing_depot_coords';

export interface FairnessInsight {
  key: FairnessInsightKey;
  direction: 'better' | 'same' | 'worse' | 'info';
  value: number;
  label: LocalizedText;
}

export interface FairnessAuditResult {
  needWeighted: StrategyFairnessMetrics;
  nearestFirst: StrategyFairnessMetrics;
  deltas: FairnessDeltas;
  insights: FairnessInsight[];
  provenance: 'MODEL_OUTPUT';
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Deterministic Gini coefficient in `[0, 1]` for non-negative values.
 * Returns `0` for empty input or when all values are `0`.
 */
export function computeGini(values: readonly number[]): number {
  const n = values.length;
  if (n === 0) {
    return 0;
  }

  const sanitized = values
    .map((v) => (Number.isFinite(v) && v > 0 ? v : 0))
    .sort((a, b) => a - b);

  const sum = sanitized.reduce((acc, v) => acc + v, 0);
  if (sum <= 0) {
    return 0;
  }

  let weightedSum = 0;
  for (let i = 0; i < n; i += 1) {
    weightedSum += (2 * (i + 1) - n - 1) * sanitized[i];
  }

  const raw = weightedSum / (n * sum);
  return roundTo(Math.min(1, Math.max(0, raw)), 6);
}

function computeMedian(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function pct(part: number, total: number): number {
  if (total <= 0) {
    return 0;
  }
  return roundTo((part / total) * 100, 2);
}

type ZoneWeightSource = Pick<Zone, 'id'> & {
  vulnerability?: number;
  essentialService?: number;
};

export function computeStrategyFairnessMetrics(
  result: AllocationResult,
  zones: readonly ZoneWeightSource[],
): StrategyFairnessMetrics {
  const zoneLookup = new Map(zones.map((z) => [z.id, z]));
  const affected = result.allocations.filter((a) => a.affectedPopulation > 0);

  if (affected.length === 0) {
    return {
      strategy: result.strategy,
      affectedZoneCount: 0,
      servedZoneCount: 0,
      giniCoefficient: 0,
      minLitresPerPerson: 0,
      medianLitresPerPerson: 0,
      meanLitresPerPerson: 0,
      maxLitresPerPerson: 0,
      zoneCoverageRate: 0,
      highVulnerabilityZoneCount: 0,
      highVulnerabilityServedCount: 0,
      highVulnerabilityCoverageRate: 0,
      essentialServiceZoneCount: 0,
      essentialServiceServedCount: 0,
      essentialServiceCoverageRate: 0,
      totalAffectedPopulation: 0,
      servedPopulation: 0,
      unservedAffectedPopulation: 0,
      totalAllocatedL: result.totalAllocatedL,
      totalUnmetDemandL: result.totalUnmetDemandL,
      provenance: 'MODEL_OUTPUT',
    };
  }

  const lppValues = affected.map((a) => a.allocatedLitresPerPerson);
  const minLpp = Math.min(...lppValues);
  const maxLpp = Math.max(...lppValues);
  const meanLpp = lppValues.reduce((sum, v) => sum + v, 0) / lppValues.length;
  const medianLpp = computeMedian(lppValues);
  const gini = computeGini(lppValues);

  let servedZoneCount = 0;
  let highVulnTotal = 0;
  let highVulnServed = 0;
  let essentialTotal = 0;
  let essentialServed = 0;
  let totalAffectedPopulation = 0;
  let servedPopulation = 0;

  for (const alloc of affected) {
    const refZone = zoneLookup.get(alloc.zoneId);
    const vulnerability = Math.max(
      1,
      refZone?.vulnerability ?? alloc.vulnerability,
    );
    const essentialService = Math.max(
      1,
      refZone?.essentialService ?? alloc.essentialService,
    );
    const isServed = alloc.tripsAssigned >= 1 && alloc.allocatedLitres > 0;

    totalAffectedPopulation += alloc.affectedPopulation;
    if (isServed) {
      servedZoneCount += 1;
      servedPopulation += alloc.affectedPopulation;
    }

    if (vulnerability > 1) {
      highVulnTotal += 1;
      if (isServed) {
        highVulnServed += 1;
      }
    }

    if (essentialService > 1) {
      essentialTotal += 1;
      if (isServed) {
        essentialServed += 1;
      }
    }
  }

  const unservedAffectedPopulation = Math.max(0, totalAffectedPopulation - servedPopulation);

  return {
    strategy: result.strategy,
    affectedZoneCount: affected.length,
    servedZoneCount,
    giniCoefficient: gini,
    minLitresPerPerson: roundTo(minLpp, 6),
    medianLitresPerPerson: roundTo(medianLpp, 6),
    meanLitresPerPerson: roundTo(meanLpp, 6),
    maxLitresPerPerson: roundTo(maxLpp, 6),
    zoneCoverageRate: pct(servedZoneCount, affected.length),
    highVulnerabilityZoneCount: highVulnTotal,
    highVulnerabilityServedCount: highVulnServed,
    highVulnerabilityCoverageRate: pct(highVulnServed, highVulnTotal),
    essentialServiceZoneCount: essentialTotal,
    essentialServiceServedCount: essentialServed,
    essentialServiceCoverageRate: pct(essentialServed, essentialTotal),
    totalAffectedPopulation,
    servedPopulation,
    unservedAffectedPopulation,
    totalAllocatedL: result.totalAllocatedL,
    totalUnmetDemandL: result.totalUnmetDemandL,
    provenance: 'MODEL_OUTPUT',
  };
}

/**
 * Head-to-head equity audit comparing Need-Weighted dispatch against the Nearest-First baseline.
 */
export function auditFairness(
  needWeightedResult: AllocationResult,
  nearestFirstResult: AllocationResult,
  zones: readonly ZoneWeightSource[],
): FairnessAuditResult {
  const nw = computeStrategyFairnessMetrics(needWeightedResult, zones);
  const nf = computeStrategyFairnessMetrics(nearestFirstResult, zones);

  const deltas: FairnessDeltas = {
    giniDelta: roundTo(nw.giniCoefficient - nf.giniCoefficient, 6),
    zoneCoverageRateDelta: roundTo(nw.zoneCoverageRate - nf.zoneCoverageRate, 2),
    highVulnerabilityCoverageRateDelta: roundTo(
      nw.highVulnerabilityCoverageRate - nf.highVulnerabilityCoverageRate,
      2,
    ),
    essentialServiceCoverageRateDelta: roundTo(
      nw.essentialServiceCoverageRate - nf.essentialServiceCoverageRate,
      2,
    ),
    unservedPopulationDelta: nw.unservedAffectedPopulation - nf.unservedAffectedPopulation,
    minLitresPerPersonDelta: roundTo(nw.minLitresPerPerson - nf.minLitresPerPerson, 6),
    medianLitresPerPersonDelta: roundTo(
      nw.medianLitresPerPerson - nf.medianLitresPerPerson,
      6,
    ),
    meanLitresPerPersonDelta: roundTo(nw.meanLitresPerPerson - nf.meanLitresPerPerson, 6),
    maxLitresPerPersonDelta: roundTo(nw.maxLitresPerPerson - nf.maxLitresPerPerson, 6),
    provenance: 'MODEL_OUTPUT',
  };

  const insights: FairnessInsight[] = [];

  if (needWeightedResult.totalAvailableSupplyL <= 0) {
    insights.push({
      key: 'zero_supply',
      direction: 'info',
      value: 0,
      label: {
        en: 'No tanker supply is available in this scenario; neither strategy could dispatch trips.',
        hi: 'इस परिदृश्य में कोई टैंकर आपूर्ति उपलब्ध नहीं है; किसी भी रणनीति से ट्रिप नहीं भेजी जा सकी।',
      },
    });
  } else {
    if (deltas.giniDelta < -0.001) {
      const reduction = roundTo(Math.abs(deltas.giniDelta), 3);
      insights.push({
        key: 'gini_improvement',
        direction: 'better',
        value: deltas.giniDelta,
        label: {
          en: `Need-weighted dispatch lowered Gini inequality by ${reduction}.`,
          hi: `आवश्यकता-आधारित वितरण ने गिनी असमानता को ${reduction} कम किया।`,
        },
      });
    } else if (deltas.giniDelta > 0.001) {
      const increase = roundTo(deltas.giniDelta, 3);
      insights.push({
        key: 'gini_higher',
        direction: 'worse',
        value: deltas.giniDelta,
        label: {
          en: `Need-weighted Gini coefficient is ${increase} higher due to prioritization weights.`,
          hi: `प्राथमिकता भार के कारण आवश्यकता-आधारित गिनी गुणांक ${increase} अधिक है।`,
        },
      });
    } else {
      insights.push({
        key: 'gini_parity',
        direction: 'same',
        value: deltas.giniDelta,
        label: {
          en: 'Both strategies produced similar per-person Gini inequality.',
          hi: 'दोनों रणनीतियों में प्रति-व्यक्ति गिनी असमानता लगभग समान रही।',
        },
      });
    }

    if (deltas.zoneCoverageRateDelta !== 0) {
      const pts = roundTo(Math.abs(deltas.zoneCoverageRateDelta), 1);
      insights.push({
        key: 'zone_coverage_gain',
        direction: deltas.zoneCoverageRateDelta > 0 ? 'better' : 'worse',
        value: deltas.zoneCoverageRateDelta,
        label: {
          en:
            deltas.zoneCoverageRateDelta > 0
              ? `Need-weighted dispatch reached ${pts}% more affected zones.`
              : `Nearest-first reached ${pts}% more affected zones.`,
          hi:
            deltas.zoneCoverageRateDelta > 0
              ? `आवश्यकता-आधारित वितरण ${pts}% अधिक प्रभावित क्षेत्रों तक पहुंचा।`
              : `निकटतम-प्रथम वितरण ${pts}% अधिक प्रभावित क्षेत्रों तक पहुंचा।`,
        },
      });
    }

    if (nw.highVulnerabilityZoneCount > 0 && deltas.highVulnerabilityCoverageRateDelta !== 0) {
      const pts = roundTo(Math.abs(deltas.highVulnerabilityCoverageRateDelta), 1);
      insights.push({
        key: 'high_vuln_coverage_gain',
        direction: deltas.highVulnerabilityCoverageRateDelta > 0 ? 'better' : 'worse',
        value: deltas.highVulnerabilityCoverageRateDelta,
        label: {
          en:
            deltas.highVulnerabilityCoverageRateDelta > 0
              ? `High-vulnerability zone coverage improved by ${pts} percentage points.`
              : `High-vulnerability zone coverage is ${pts} percentage points lower.`,
          hi:
            deltas.highVulnerabilityCoverageRateDelta > 0
              ? `अति-संवेदनशील क्षेत्रों का कवरेज ${pts} प्रतिशत अंक बढ़ा।`
              : `अति-संवेदनशील क्षेत्रों का कवरेज ${pts} प्रतिशत अंक कम है।`,
        },
      });
    }

    if (nw.essentialServiceZoneCount > 0 && deltas.essentialServiceCoverageRateDelta !== 0) {
      const pts = roundTo(Math.abs(deltas.essentialServiceCoverageRateDelta), 1);
      insights.push({
        key: 'essential_service_coverage_gain',
        direction: deltas.essentialServiceCoverageRateDelta > 0 ? 'better' : 'worse',
        value: deltas.essentialServiceCoverageRateDelta,
        label: {
          en:
            deltas.essentialServiceCoverageRateDelta > 0
              ? `Essential-service zone coverage improved by ${pts} percentage points.`
              : `Essential-service zone coverage is ${pts} percentage points lower.`,
          hi:
            deltas.essentialServiceCoverageRateDelta > 0
              ? `आवश्यक सेवा क्षेत्रों का कवरेज ${pts} प्रतिशत अंक बढ़ा।`
              : `आवश्यक सेवा क्षेत्रों का कवरेज ${pts} प्रतिशत अंक कम है।`,
        },
      });
    }

    if (deltas.unservedPopulationDelta !== 0) {
      const diff = Math.abs(deltas.unservedPopulationDelta);
      insights.push({
        key: 'unserved_population_reduction',
        direction: deltas.unservedPopulationDelta < 0 ? 'better' : 'worse',
        value: deltas.unservedPopulationDelta,
        label: {
          en:
            deltas.unservedPopulationDelta < 0
              ? `${diff.toLocaleString('en-US')} fewer residents remain in unserved zones (modeled estimate).`
              : `${diff.toLocaleString('en-US')} more residents remain in unserved zones (modeled estimate).`,
          hi:
            deltas.unservedPopulationDelta < 0
              ? `${diff.toLocaleString('en-US')} कम निवासी बिना टैंकर सेवा वाले क्षेत्रों में हैं (अनुमानित)।`
              : `${diff.toLocaleString('en-US')} अधिक निवासी बिना टैंकर सेवा वाले क्षेत्रों में हैं (अनुमानित)।`,
        },
      });
    }
  }

  if (nearestFirstResult.depotCoordMissing) {
    insights.push({
      key: 'missing_depot_coords',
      direction: 'info',
      value: 0,
      label: {
        en: 'Tanker depot coordinates are unavailable; nearest-first falls back to deterministic zone ID order.',
        hi: 'टैंकर डिपो के निर्देशांक उपलब्ध नहीं हैं; निकटतम-प्रथम रणनीति क्षेत्र आईडी क्रम का उपयोग करती है।',
      },
    });
  }

  return {
    needWeighted: nw,
    nearestFirst: nf,
    deltas,
    insights,
    provenance: 'MODEL_OUTPUT',
  };
}
