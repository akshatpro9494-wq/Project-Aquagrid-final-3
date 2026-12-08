import { describe, expect, it } from 'vitest';
import type { Tanker } from '../../data/types';
import {
  allocateNearestFirst,
  allocateNeedWeighted,
  auditFairness,
  computeGini,
  type AllocatableZone,
} from '../index';

function makeZone(overrides: Partial<AllocatableZone> & { id: string }): AllocatableZone {
  return {
    name: { en: overrides.id, hi: overrides.id },
    tankId: `tank-${overrides.id}`,
    estimatedPopulation: 5000,
    vulnerability: 1,
    essentialService: 1,
    lat: 23.16,
    lng: 79.93,
    provenance: 'SYNTHETIC',
    ...overrides,
  };
}

describe('fairness audit & equity lens', () => {
  it('keeps Gini coefficient strictly within [0, 1] across edge cases', () => {
    expect(computeGini([])).toBe(0);
    expect(computeGini([0, 0, 0])).toBe(0);
    expect(computeGini([10])).toBe(0);
    expect(computeGini([12, 12, 12, 12])).toBe(0);

    const skewed = computeGini([0, 0, 0, 100]);
    expect(skewed).toBeGreaterThan(0.7);
    expect(skewed).toBeLessThanOrEqual(1);

    const mixed = computeGini([2, 5, 8, 15, 22]);
    expect(mixed).toBeGreaterThanOrEqual(0);
    expect(mixed).toBeLessThanOrEqual(1);
  });

  it('shows Need-Weighted outperforms Nearest-First on vulnerable & essential-service coverage in skewed scenarios', () => {
    // Depot sits right next to a low-vulnerability, non-essential residential zone
    // with huge demand; two distant zones contain high vulnerability & hospitals.
    const depot = { lat: 23.16, lng: 79.93 };
    const closeLowNeed = makeZone({
      id: 'zone-close-low',
      estimatedPopulation: 20000, // target demand = 300,000L
      vulnerability: 1,
      essentialService: 1,
      lat: 23.1605,
      lng: 79.9305,
    });
    const farHospital = makeZone({
      id: 'zone-far-hospital',
      estimatedPopulation: 15000,
      vulnerability: 1.8,
      essentialService: 2.2,
      lat: 23.22,
      lng: 79.96,
    });
    const farVulnerable = makeZone({
      id: 'zone-far-vulnerable',
      estimatedPopulation: 16000,
      vulnerability: 2.0,
      essentialService: 1.5,
      lat: 23.25,
      lng: 79.82,
    });

    const zones = [closeLowNeed, farHospital, farVulnerable];
    const tankers: Tanker[] = [
      { id: 't1', capacityL: 10000, depotLat: depot.lat, depotLng: depot.lng, provenance: 'SYNTHETIC' },
      { id: 't2', capacityL: 10000, depotLat: depot.lat, depotLng: depot.lng, provenance: 'SYNTHETIC' },
    ];

    const input = {
      affectedZones: zones.map((zone) => ({ zone, severity: 3 })),
      tankers,
      tripsPerTanker: 3, // 60,000L total — scarce relative to demand
      outageHours: 24,
      targetLitresPerPerson: 15,
    };

    const nw = allocateNeedWeighted(input);
    const nf = allocateNearestFirst(input);
    const audit = auditFairness(nw, nf, zones);

    expect(audit.provenance).toBe('MODEL_OUTPUT');
    expect(audit.needWeighted.giniCoefficient).toBeGreaterThanOrEqual(0);
    expect(audit.needWeighted.giniCoefficient).toBeLessThanOrEqual(1);
    expect(audit.nearestFirst.giniCoefficient).toBeGreaterThanOrEqual(0);
    expect(audit.nearestFirst.giniCoefficient).toBeLessThanOrEqual(1);

    // Nearest-first dumps all 60,000L into closeLowNeed (0% high-vuln / essential coverage)
    expect(audit.nearestFirst.highVulnerabilityCoverageRate).toBe(0);
    expect(audit.nearestFirst.essentialServiceCoverageRate).toBe(0);

    // Need-weighted prioritizes the distant hospital & vulnerable zones
    expect(audit.needWeighted.highVulnerabilityCoverageRate).toBeGreaterThan(
      audit.nearestFirst.highVulnerabilityCoverageRate,
    );
    expect(audit.needWeighted.essentialServiceCoverageRate).toBeGreaterThan(
      audit.nearestFirst.essentialServiceCoverageRate,
    );
    expect(audit.deltas.highVulnerabilityCoverageRateDelta).toBeGreaterThan(0);
    expect(audit.deltas.essentialServiceCoverageRateDelta).toBeGreaterThan(0);
    expect(audit.insights.length).toBeGreaterThan(0);

    for (const insight of audit.insights) {
      expect(insight.label.en.length).toBeGreaterThan(0);
      expect(insight.label.hi.length).toBeGreaterThan(0);
    }
  });

  it('handles zero-supply scenarios gracefully with informative insight', () => {
    const z1 = makeZone({ id: 'z1', vulnerability: 1.5, essentialService: 1.5 });
    const input = {
      affectedZones: [{ zone: z1, severity: 2 }],
      tankers: [],
      tripsPerTanker: 0,
      outageHours: 12,
    };
    const audit = auditFairness(
      allocateNeedWeighted(input),
      allocateNearestFirst(input),
      [z1],
    );
    expect(audit.needWeighted.giniCoefficient).toBe(0);
    expect(audit.needWeighted.zoneCoverageRate).toBe(0);
    expect(audit.needWeighted.unservedAffectedPopulation).toBe(5000);
    expect(audit.insights.some((i) => i.key === 'zero_supply')).toBe(true);
  });
});
