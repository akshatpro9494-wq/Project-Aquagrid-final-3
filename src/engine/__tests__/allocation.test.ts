import { describe, expect, it } from 'vitest';
import type { Tanker } from '../../data/types';
import {
  allocateNearestFirst,
  allocateNeedWeighted,
  computeDurationFactor,
  computeZonePriority,
  haversineDistanceKm,
  type AllocatableZone,
} from '../index';
import { loadSeedDataset } from './testHelpers';

function makeZone(overrides: Partial<AllocatableZone> & { id: string }): AllocatableZone {
  return {
    name: { en: overrides.id, hi: overrides.id },
    tankId: `tank-${overrides.id}`,
    estimatedPopulation: 10000,
    vulnerability: 1,
    essentialService: 1,
    lat: 23.16,
    lng: 79.93,
    provenance: 'SYNTHETIC',
    ...overrides,
  };
}

function makeTanker(overrides: Partial<Tanker> & { id: string }): Tanker {
  return {
    capacityL: 10000,
    depotLat: 23.165,
    depotLng: 79.932,
    provenance: 'SYNTHETIC',
    ...overrides,
  };
}

describe('tanker allocation & core invariants', () => {
  const seed = loadSeedDataset();

  it('implements the exact priority formula Priority = (P*S*D*V*E) / (1 + R/R_ref)', () => {
    const D = computeDurationFactor(24); // 1 + 24/24 = 2
    expect(D).toBe(2);

    const b = computeZonePriority({
      population: 1000,
      severity: 2.5,
      durationFactor: D,
      vulnerability: 1.5,
      essentialService: 2,
      reliefReceivedLpp: 15,
      targetLpp: 15,
    });

    // (1000 * 2.5 * 2 * 1.5 * 2) / (1 + 15/15) = 15000 / 2 = 7500
    expect(b.numerator).toBe(15000);
    expect(b.denominator).toBe(2);
    expect(b.priority).toBe(7500);
    expect(b.provenance).toBe('MODEL_OUTPUT');
  });

  it('NEVER exceeds total available tanker supply across normal, zero-supply, oversupply, and edge cases', () => {
    const zones = seed.zones.slice(0, 6).map((zone) => ({ zone, severity: 3 }));
    const cases = [
      { label: 'normal', tankers: seed.tankers, tripsPerTanker: 3, cap: false },
      { label: 'zero tankers', tankers: [], tripsPerTanker: 5, cap: false },
      { label: 'zero trips', tankers: seed.tankers, tripsPerTanker: 0, cap: false },
      {
        label: 'oversupply uncapped',
        tankers: [makeTanker({ id: 'big', capacityL: 5_000_000 })],
        tripsPerTanker: 4,
        cap: false,
      },
      {
        label: 'oversupply capped at target demand',
        tankers: [makeTanker({ id: 'big', capacityL: 5_000_000 })],
        tripsPerTanker: 4,
        cap: true,
      },
      {
        label: 'empty zones',
        tankers: seed.tankers,
        tripsPerTanker: 3,
        cap: false,
        emptyZones: true,
      },
    ];

    for (const c of cases) {
      const input = {
        affectedZones: c.emptyZones ? [] : zones,
        tankers: c.tankers,
        tripsPerTanker: c.tripsPerTanker,
        outageHours: 24,
        targetLitresPerPerson: 15,
        capAtTargetDemand: c.cap,
      };
      const nw = allocateNeedWeighted(input);
      const nf = allocateNearestFirst(input);

      expect(nw.totalAllocatedL, `NW ${c.label}`).toBeLessThanOrEqual(nw.totalAvailableSupplyL);
      expect(nf.totalAllocatedL, `NF ${c.label}`).toBeLessThanOrEqual(nf.totalAvailableSupplyL);
      expect(nw.remainingSupplyL, `NW rem ${c.label}`).toBeGreaterThanOrEqual(0);
      expect(nf.remainingSupplyL, `NF rem ${c.label}`).toBeGreaterThanOrEqual(0);
      expect(nw.totalAvailableSupplyL).toBe(nf.totalAvailableSupplyL);
      expect(nw.provenance).toBe('MODEL_OUTPUT');
      expect(nf.provenance).toBe('MODEL_OUTPUT');

      const sumNw = nw.allocations.reduce((s, a) => s + a.allocatedLitres, 0);
      const sumNf = nf.allocations.reduce((s, a) => s + a.allocatedLitres, 0);
      expect(sumNw).toBeLessThanOrEqual(nw.totalAvailableSupplyL + 1e-6);
      expect(sumNf).toBeLessThanOrEqual(nf.totalAvailableSupplyL + 1e-6);
    }
  });

  it('is strictly deterministic (byte-for-byte identical outputs across repeated runs)', () => {
    const input = {
      affectedZones: seed.zones.map((zone) => ({ zone, severity: 2.4 })),
      tankers: seed.tankers,
      tripsPerTanker: 5,
      outageHours: 30,
      targetLitresPerPerson: 15,
      depotCoords: { lat: 23.1686, lng: 79.9339 },
    };

    const nw1 = allocateNeedWeighted(input);
    const nw2 = allocateNeedWeighted(input);
    expect(JSON.stringify(nw1)).toBe(JSON.stringify(nw2));

    const nf1 = allocateNearestFirst(input);
    const nf2 = allocateNearestFirst(input);
    expect(JSON.stringify(nf1)).toBe(JSON.stringify(nf2));
  });

  it('Gap #1: clamps essentialService = 0 or omitted to 1 so zones are never zeroed out', () => {
    const zZero = makeZone({ id: 'z-zero', essentialService: 0, estimatedPopulation: 5000 });
    const zOmitted = makeZone({
      id: 'z-omitted',
      essentialService: undefined,
      estimatedPopulation: 5000,
    });
    const zNormal = makeZone({ id: 'z-normal', essentialService: 1, estimatedPopulation: 5000 });

    const res = allocateNeedWeighted({
      affectedZones: [
        { zone: zZero, severity: 2 },
        { zone: zOmitted, severity: 2 },
        { zone: zNormal, severity: 2 },
      ],
      tankers: [makeTanker({ id: 't1', capacityL: 10000 })],
      tripsPerTanker: 3,
      outageHours: 24,
      targetLitresPerPerson: 15,
    });

    for (const id of ['z-zero', 'z-omitted', 'z-normal']) {
      const alloc = res.allocations.find((a) => a.zoneId === id)!;
      expect(alloc.essentialService).toBe(1);
      expect(alloc.initialPriority).toBeGreaterThan(0);
      expect(alloc.tripsAssigned).toBe(1);
      expect(alloc.allocatedLitres).toBe(10000);
    }

    // Exact ties break deterministically by zone.id ascending: z-normal -> z-omitted -> z-zero
    expect(res.dispatchLog.map((d) => d.zoneId)).toEqual([
      'z-normal',
      'z-omitted',
      'z-zero',
    ]);
  });

  it('Gap #2: higher previousReliefLitresPerPerson lowers a zone priority relative to an identical unserved zone', () => {
    const zServedEarlier = makeZone({ id: 'zone-a', estimatedPopulation: 4000 });
    const zUnserved = makeZone({ id: 'zone-b', estimatedPopulation: 4000 });

    const res = allocateNeedWeighted({
      affectedZones: [
        { zone: zServedEarlier, severity: 3 },
        { zone: zUnserved, severity: 3 },
      ],
      tankers: [makeTanker({ id: 't1', capacityL: 10000 })],
      tripsPerTanker: 1,
      outageHours: 24,
      targetLitresPerPerson: 15,
      previousReliefLitresPerPerson: {
        'zone-a': 10,
        'zone-b': 0,
      },
    });

    const a = res.allocations.find((x) => x.zoneId === 'zone-a')!;
    const b = res.allocations.find((x) => x.zoneId === 'zone-b')!;

    expect(a.initialPriority).toBeLessThan(b.initialPriority);
    expect(b.tripsAssigned).toBe(1);
    expect(a.tripsAssigned).toBe(0);
  });

  it('Gap #3: Nearest-First handles null zone and depot coordinates gracefully without NaN or throwing', () => {
    const zMissing = makeZone({ id: 'a-missing', lat: null, lng: null, estimatedPopulation: 500 });
    const zFar = makeZone({ id: 'b-far', lat: 23.255, lng: 79.6, estimatedPopulation: 500 });
    const zNear = makeZone({ id: 'c-near', lat: 23.166, lng: 79.933, estimatedPopulation: 500 });

    // With depot coords: located zones ranked before unlocated
    const withDepot = allocateNearestFirst({
      affectedZones: [
        { zone: zMissing, severity: 3 },
        { zone: zFar, severity: 3 },
        { zone: zNear, severity: 3 },
      ],
      tankers: [makeTanker({ id: 't1', capacityL: 8000, depotLat: 23.165, depotLng: 79.932 })],
      tripsPerTanker: 3,
      outageHours: 24,
      targetLitresPerPerson: 15, // each zone needs 7500L (1 trip satisfies)
    });

    expect(withDepot.dispatchLog.map((d) => d.zoneId)).toEqual([
      'c-near',
      'b-far',
      'a-missing',
    ]);
    const missingAlloc = withDepot.allocations.find((a) => a.zoneId === 'a-missing')!;
    expect(missingAlloc.distanceKm).toBeNull();
    expect(missingAlloc.coordMissing).toBe(true);

    for (const a of withDepot.allocations) {
      if (a.distanceKm !== null) {
        expect(Number.isNaN(a.distanceKm)).toBe(false);
        expect(a.distanceKm).toBeGreaterThanOrEqual(0);
      }
    }

    // With null depot coords (matching seed tankers.json): never throws or emits NaN
    const noDepot = allocateNearestFirst({
      affectedZones: seed.zones.map((zone) => ({ zone, severity: 2 })),
      tankers: seed.tankers,
      tripsPerTanker: 2,
      outageHours: 24,
    });
    expect(noDepot.depotCoordMissing).toBe(true);
    expect(noDepot.totalAllocatedL).toBe(noDepot.totalAvailableSupplyL);
    for (const a of noDepot.allocations) {
      expect(a.distanceKm).toBeNull();
      expect(a.coordMissing).toBe(true);
    }
  });

  it('assigns zero water and zero trips to zero-population zones', () => {
    const zZeroPop = makeZone({
      id: 'zone-empty',
      estimatedPopulation: 0,
      vulnerability: 3,
      essentialService: 3,
    });
    const zPop = makeZone({ id: 'zone-real', estimatedPopulation: 2000 });

    const nw = allocateNeedWeighted({
      affectedZones: [
        { zone: zZeroPop, severity: 3 },
        { zone: zPop, severity: 1 },
      ],
      tankers: [makeTanker({ id: 't1', capacityL: 10000 })],
      tripsPerTanker: 2,
      outageHours: 24,
    });
    const emptyAlloc = nw.allocations.find((a) => a.zoneId === 'zone-empty')!;
    expect(emptyAlloc.initialPriority).toBe(0);
    expect(emptyAlloc.tripsAssigned).toBe(0);
    expect(emptyAlloc.allocatedLitres).toBe(0);

    // Only zero-population zones => 0 water allocated
    const allZero = allocateNeedWeighted({
      affectedZones: [{ zone: zZeroPop, severity: 3 }],
      tankers: [makeTanker({ id: 't1', capacityL: 10000 })],
      tripsPerTanker: 2,
      outageHours: 24,
    });
    expect(allZero.totalAllocatedL).toBe(0);
    expect(allZero.totalTripsDispatched).toBe(0);
  });

  it('computes accurate Haversine distances', () => {
    expect(haversineDistanceKm(23.16, 79.93, 23.16, 79.93)).toBe(0);
    const km = haversineDistanceKm(23.150176, 79.881305, 23.163649, 79.925051);
    expect(km).toBeGreaterThan(4);
    expect(km).toBeLessThan(6);
  });
});
