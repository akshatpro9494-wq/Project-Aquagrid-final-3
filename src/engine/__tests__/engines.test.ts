import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  appendCitizenReport,
  calculateHouseholdWater,
  clearCitizenReports,
  computeDataFreshness,
  computeForecast,
  computeResilienceScores,
  createCitizenReport,
  loadCitizenReports,
  removeCitizenReport,
  saveCitizenReports,
  validateCitizenReportInput,
  type StorageLike,
} from '../index';
import {
  selectActiveReplayFrame,
  selectAllocationComparison,
  selectCalculatorResult,
  selectForecastReport,
  selectResilienceReport,
  selectSimulationResult,
  useAppStore,
} from '../../app/store';
import { loadSeedDataset } from './testHelpers';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('household water calculator', () => {
  it('computes requirement breakdown, special-needs buffers, and explicit provenance tags', () => {
    const res = calculateHouseholdWater({
      householdSize: 4,
      outageHours: 24,
      storedLitres: 50,
      hasInfants: true,
      hasElderly: true,
      hasMedicalNeed: true,
    });

    expect(res.provenance).toBe('MODEL_OUTPUT');
    expect(res.breakdown.provenance).toBe('MODEL_OUTPUT');
    expect(res.inputs.provenance).toBe('USER_ENTERED');
    expect(res.storedLitresProvenance).toBe('USER_ENTERED');

    // Base: 4 * (3 + 3 + 9) = 60L; buffers: 5 + 3 + 7 = 15L; total = 75L
    expect(res.breakdown.drinkingL).toBe(12);
    expect(res.breakdown.cookingL).toBe(12);
    expect(res.breakdown.hygieneL).toBe(36);
    expect(res.breakdown.specialNeedsBufferL).toBe(15);
    expect(res.breakdown.totalRequiredL).toBe(75);
    expect(res.netBalanceL).toBe(-25);
    expect(res.deficitL).toBe(25);
    expect(res.surplusL).toBe(0);
    expect(res.reserveStatus).toBe('deficit');
    expect(res.estimatedHoursRemaining).toBe(16);

    expect(res.conservationTipKeys).toContain('protect_infant_water_supply');
    expect(res.conservationTipKeys).toContain('support_elderly_hydration');
    expect(res.conservationTipKeys).toContain('reserve_medical_sanitation_water');
    expect(res.conservationTipKeys).toContain('plan_early_refill');
  });

  it('clamps invalid/negative inputs safely without NaN', () => {
    const res = calculateHouseholdWater({
      householdSize: 0,
      outageHours: -10,
      storedLitres: Number.NaN,
      hasInfants: false,
      hasElderly: false,
      hasMedicalNeed: false,
    });

    expect(res.inputs.householdSize).toBe(1);
    expect(res.inputs.outageHours).toBe(1);
    expect(res.inputs.storedLitres).toBe(0);
    expect(Number.isFinite(res.breakdown.totalRequiredL)).toBe(true);
    expect(Number.isFinite(res.estimatedHoursRemaining)).toBe(true);
    expect(res.breakdown.totalRequiredL).toBeGreaterThan(0);
  });
});

describe('resilience score & repeated-failure heatmap', () => {
  const seed = loadSeedDataset();
  const evalNow = '2026-12-08T11:00:00+05:30';

  it('computes 0–100 scores for every tank & zone with explicit factors and MODEL_OUTPUT provenance', () => {
    const report = computeResilienceScores(seed, evalNow);

    expect(report.provenance).toBe('MODEL_OUTPUT');
    expect(report.summary.provenance).toBe('MODEL_OUTPUT');
    expect(report.tanks.length).toBe(seed.tanks.length);
    expect(report.zones.length).toBe(seed.zones.length);

    for (const item of [...report.tanks, ...report.zones]) {
      expect(item.score).toBeGreaterThanOrEqual(0);
      expect(item.score).toBeLessThanOrEqual(100);
      expect(item.provenance).toBe('MODEL_OUTPUT');
      expect(['low', 'moderate', 'high', 'critical']).toContain(item.heatmapTier);
      for (const f of item.factors) {
        expect(f.provenance).toBe('MODEL_OUTPUT');
        expect(f.penaltyPoints).toBeGreaterThanOrEqual(0);
      }
    }

    // Kilkari Garden appears in 4 Ramnagra incidents (valve, second leak, excavation, power)
    const kilkari = report.tankById['kilkari-garden'];
    const katanga = report.tankById['katanga'];
    expect(kilkari.failureCount).toBe(4);
    expect(katanga.failureCount).toBe(0);
    expect(kilkari.score).toBeLessThan(katanga.score);
    expect(report.summary.mostAffectedTankId).toBe('kilkari-garden');
  });
});

describe('confidence-labelled forecast & uncertainty inspector', () => {
  const seed = loadSeedDataset();

  it('derives fresh vs stale dataset flags (>36h threshold) and explicit uncertainty reasons', () => {
    const freshNow = '2026-12-08T12:00:00Z'; // ~6.4h after meta.lastSuccessfulRefresh
    const staleNow = '2026-12-11T12:00:00Z'; // >78h after meta.lastSuccessfulRefresh

    expect(computeDataFreshness(seed.meta.lastSuccessfulRefresh, freshNow).isStale).toBe(false);
    expect(computeDataFreshness(seed.meta.lastSuccessfulRefresh, staleNow).isStale).toBe(true);

    const freshReport = computeForecast(seed, freshNow);
    const staleReport = computeForecast(seed, staleNow);

    expect(freshReport.provenance).toBe('MODEL_OUTPUT');
    expect(freshReport.isDatasetStale).toBe(false);
    expect(staleReport.isDatasetStale).toBe(true);

    const chaupatiFresh = freshReport.tankById['chaupati'];
    expect(chaupatiFresh.currentStatus).toBe('unconfirmed');
    expect(chaupatiFresh.uncertaintyReasonKeys).toContain('unconfirmed_restoration');
    expect(chaupatiFresh.uncertaintyReasonKeys).toContain('unmapped_upstream_plant');
    expect(chaupatiFresh.uncertaintyReasonKeys).toContain('no_live_telemetry');

    const medicalFresh = freshReport.zoneById['zone-medical'];
    expect(medicalFresh.currentStatus).toBe('no_recent_report');
    expect(medicalFresh.uncertaintyReasonKeys).toContain('no_recent_incident_report');

    const birlaFresh = freshReport.tankById['birla-dharamshala'];
    expect(birlaFresh.uncertaintyReasonKeys).toContain('missing_coordinates');

    const chaupatiStale = staleReport.tankById['chaupati'];
    expect(chaupatiStale.uncertaintyReasonKeys).toContain('stale_dataset_refresh');
    expect(chaupatiStale.confidenceScore).toBeLessThanOrEqual(chaupatiFresh.confidenceScore);
  });
});

describe('citizen local reports helper', () => {
  it('validates drafts, tags USER_ENTERED, and generates deterministic unique IDs', () => {
    const validZones = new Set(['zone-medical', 'zone-wright-town']);
    const bad = validateCitizenReportInput(
      { zoneId: 'unknown', category: 'bad_cat', severity: 5, note: 'x'.repeat(501) },
      validZones,
    );
    expect(bad.valid).toBe(false);
    expect(bad.errors.length).toBe(4);

    const now = '2026-12-08T10:00:00+05:30';
    const first = createCitizenReport(
      { zoneId: 'zone-medical', category: 'no_supply', severity: 3, note: '  Dry tap since 6am  ' },
      now,
      [],
      validZones,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    expect(first.report.provenance).toBe('USER_ENTERED');
    expect(first.report.note).toBe('Dry tap since 6am');

    const second = createCitizenReport(
      { zoneId: 'zone-medical', category: 'no_supply', severity: 3, note: 'Still dry' },
      now,
      [first.report],
      validZones,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.report.id).not.toBe(first.report.id);
  });

  it('persists, removes, clears, and survives corrupt or throwing storage safely', () => {
    const mem = createMemoryStorage();
    const res = createCitizenReport(
      { zoneId: 'zone-chaupati', category: 'pipeline_leak', severity: 2, note: 'Near gate' },
      '2026-12-08T09:00:00+05:30',
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    appendCitizenReport(res.report, mem);
    expect(loadCitizenReports(mem)).toEqual([res.report]);

    removeCitizenReport(res.report.id, mem);
    expect(loadCitizenReports(mem)).toEqual([]);

    saveCitizenReports([res.report], mem);
    clearCitizenReports(mem);
    expect(loadCitizenReports(mem)).toEqual([]);

    // Corrupt JSON returns []
    mem.setItem('aquagrid.citizenReports.v1', '{not-valid-json');
    expect(loadCitizenReports(mem)).toEqual([]);

    // Throwing storage never throws
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadCitizenReports(broken)).toEqual([]);
    expect(saveCitizenReports([res.report], broken)).toBe(false);
    expect(clearCitizenReports(broken)).toBe(false);
  });
});

describe('Zustand store integration & pure engine guardrails', () => {
  const seed = loadSeedDataset();

  it('hydrates dataset, checks 36h staleness, and runs derived selectors', () => {
    const store = useAppStore.getState();
    store.setData(seed, '2026-12-10T18:00:00Z'); // > 60h after meta refresh -> stale
    expect(useAppStore.getState().dataStatus).toBe('ready');
    expect(useAppStore.getState().isDataStale).toBe(true);

    store.setReferenceNowIso('2026-12-08T10:00:00Z'); // ~4.4h -> fresh
    expect(useAppStore.getState().isDataStale).toBe(false);

    store.togglePlantFailure('ramnagra');
    const sim = selectSimulationResult(useAppStore.getState());
    expect(sim?.summary.affectedTankCount).toBe(24);

    const alloc = selectAllocationComparison(useAppStore.getState());
    expect(alloc?.needWeighted.totalAllocatedL).toBeLessThanOrEqual(
      alloc?.needWeighted.totalAvailableSupplyL ?? 0,
    );

    store.nextReplayFrame();
    expect(selectActiveReplayFrame(useAppStore.getState())?.index).toBe(1);

    const calc = selectCalculatorResult(useAppStore.getState());
    expect(calc.provenance).toBe('MODEL_OUTPUT');

    expect(selectResilienceReport(useAppStore.getState())?.tanks.length).toBe(26);
    expect(selectForecastReport(useAppStore.getState())?.zones.length).toBe(26);

    // Clean reset
    store.resetScenario();
    store.resetReplay();
  });

  it('keeps all src/engine/*.ts modules pure TypeScript with zero React imports or Math.random()', () => {
    const engineDir = path.resolve(process.cwd(), 'src/engine');
    const files = fs
      .readdirSync(engineDir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const file of files) {
      const raw = fs.readFileSync(path.join(engineDir, file), 'utf8');
      const codeOnly = raw
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      expect(codeOnly, `${file} must not import React`).not.toMatch(/from\s+['"]react['"]/);
      expect(codeOnly, `${file} must not call Math.random()`).not.toMatch(/Math\.random\s*\(/);
      expect(codeOnly, `${file} must not call Date.now()`).not.toMatch(/Date\.now\s*\(/);
    }
  });
});
