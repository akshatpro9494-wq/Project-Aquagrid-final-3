import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DatasetBundle, Incident, MetaInfo } from '../../data/types';
import {
  WATER_DIARY_STORAGE_KEY,
  computeDiaryContinuityStats,
  createWaterDiaryEntry,
  escapeCsvCell,
  estimateZoneRecoveryWindow,
  exportDiaryToCsv,
  exportDiaryToJson,
  getSyntheticDemoReports,
  groupCitizenReports,
  isSafeHttpUrl,
  loadWaterDiary,
  simulateRecoveryTimeline,
  validateIncidentRecord,
  validateIncidentsDataset,
  validateMetaInfo,
  type ClusterableReport,
  type SimulationScenario,
  type StorageLike,
} from '../index';
import { buildLocalHelpAnswer } from '../../features/chat/localHelp';

const DATA_DIR = path.resolve(process.cwd(), 'public', 'data');

function loadSeedBundle(): DatasetBundle {
  const read = <T,>(file: string): T =>
    JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8')) as T;

  return {
    plants: read('plants.json'),
    tanks: read('tanks.json'),
    zones: read('zones.json'),
    edges: read('edges.json'),
    incidents: read('incidents.json'),
    tankers: read('tankers.json'),
    meta: read('meta.json'),
  };
}

function makeMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe('Stage 5: Report Grouping / Duplicate Detection', () => {
  const bundle = loadSeedBundle();
  const baseMs = Date.parse('2026-12-08T12:00:00.000Z');
  const zoneA = bundle.zones[0].id;
  const zoneB = bundle.zones[1].id;

  it('clusters duplicate reports inside the rolling window and splits outside it', () => {
    const reports: ClusterableReport[] = [
      {
        id: 'r1',
        zoneId: zoneA,
        category: 'no_supply',
        severity: 3,
        note: 'Dry tap 1',
        createdAt: new Date(baseMs - 2 * 3_600_000).toISOString(),
        provenance: 'USER_ENTERED',
      },
      {
        id: 'r2',
        zoneId: zoneA,
        category: 'no_supply',
        severity: 2,
        note: 'Dry tap 2',
        createdAt: new Date(baseMs - 5 * 3_600_000).toISOString(),
        provenance: 'USER_ENTERED',
      },
      {
        id: 'r3',
        zoneId: zoneA,
        category: 'no_supply',
        severity: 3,
        note: 'Dry tap 3',
        createdAt: new Date(baseMs - 8 * 3_600_000).toISOString(),
        provenance: 'USER_ENTERED',
      },
      // Outside 24h rolling gap from r3 (gap = 32h)
      {
        id: 'r4',
        zoneId: zoneA,
        category: 'no_supply',
        severity: 1,
        note: 'Older report',
        createdAt: new Date(baseMs - 40 * 3_600_000).toISOString(),
        provenance: 'USER_ENTERED',
      },
      // Distinct category in same zone
      {
        id: 'r5',
        zoneId: zoneA,
        category: 'low_pressure',
        severity: 2,
        note: 'Low pressure note',
        createdAt: new Date(baseMs - 3 * 3_600_000).toISOString(),
        provenance: 'USER_ENTERED',
      },
      // Distinct zone, same category (corroborated pair)
      {
        id: 'r6',
        zoneId: zoneB,
        category: 'no_supply',
        severity: 2,
        note: 'Zone B note 1',
        createdAt: new Date(baseMs - 1 * 3_600_000).toISOString(),
        provenance: 'USER_ENTERED',
      },
      {
        id: 'r7',
        zoneId: zoneB,
        category: 'no_supply',
        severity: 2,
        note: 'Zone B note 2',
        createdAt: new Date(baseMs - 4 * 3_600_000).toISOString(),
        provenance: 'USER_ENTERED',
      },
    ];

    const summary = groupCitizenReports(reports, bundle.zones, 24);
    expect(summary.provenance).toBe('MODEL_OUTPUT');
    expect(summary.totalReports).toBe(7);
    expect(summary.clusterCount).toBe(4);
    expect(summary.duplicatesCollapsed).toBe(3);
    expect(summary.hotspotCount).toBe(1); // 3 reports with maxSeverity 3
    expect(summary.corroboratedCount).toBe(1); // 2 reports in zoneB
    expect(summary.userReportCount).toBe(7);
    expect(summary.syntheticReportCount).toBe(0);

    const hotspot = summary.clusters[0];
    expect(hotspot.zoneId).toBe(zoneA);
    expect(hotspot.reportCount).toBe(3);
    expect(hotspot.confidenceHint).toBe('hotspot');
    expect(hotspot.includesSynthetic).toBe(false);
    expect(hotspot.provenances).toEqual(['USER_ENTERED']);
  });

  it('keeps SYNTHETIC demo reports explicitly tagged and deterministic', () => {
    const first = getSyntheticDemoReports(baseMs, bundle.zones);
    const second = getSyntheticDemoReports(baseMs, bundle.zones);
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((r) => r.provenance === 'SYNTHETIC')).toBe(true);

    const summary = groupCitizenReports(first, bundle.zones, 24);
    expect(summary.syntheticReportCount).toBe(first.length);
    expect(summary.userReportCount).toBe(0);
    expect(summary.clusters.every((c) => c.includesSynthetic)).toBe(true);
  });
});

describe('Stage 5: Hydraulic Recovery Timeline Simulator', () => {
  const bundle = loadSeedBundle();
  const nowIso = '2026-12-08T06:00:00.000Z';

  const ramnagraScenario: SimulationScenario = {
    failedPlantIds: ['ramnagra'],
    failedTankIds: [],
    cutEdgeIds: [],
    outageHours: 24,
    availableTankerCount: bundle.tankers.length,
    tripsPerTanker: 3,
    targetLitresPerPerson: 15,
  };

  it('is deterministic and produces 4 monotonically ordered stages tagged MODEL_OUTPUT', () => {
    const run1 = simulateRecoveryTimeline(bundle, ramnagraScenario, nowIso, 6);
    const run2 = simulateRecoveryTimeline(bundle, ramnagraScenario, nowIso, 6);
    expect(run1).toEqual(run2);
    expect(run1.provenance).toBe('MODEL_OUTPUT');
    expect(run1.hasActiveDisruption).toBe(true);
    expect(run1.milestones.map((m) => m.stage)).toEqual([
      'repair',
      'pressurization',
      'tank_refill',
      'tail_end_restoration',
    ]);

    for (let i = 0; i < run1.milestones.length; i++) {
      const m = run1.milestones[i];
      expect(m.provenance).toBe('MODEL_OUTPUT');
      expect(m.startHours).toBeGreaterThanOrEqual(0);
      expect(m.startHours).toBeLessThanOrEqual(m.expectedHours);
      expect(m.expectedHours).toBeLessThanOrEqual(m.endHours);
      if (i > 0) {
        expect(m.expectedHours).toBeGreaterThanOrEqual(run1.milestones[i - 1].expectedHours);
      }
    }

    expect(run1.zoneWindows.length).toBeGreaterThan(0);
    for (const zw of run1.zoneWindows) {
      expect(zw.provenance).toBe('MODEL_OUTPUT');
      expect(zw.minHours).toBeGreaterThanOrEqual(0);
      expect(zw.minHours).toBeLessThanOrEqual(zw.expectedHours);
      expect(zw.expectedHours).toBeLessThanOrEqual(zw.maxHours);
    }
    expect(run1.overallMinHours).toBeLessThanOrEqual(run1.overallExpectedHours);
    expect(run1.overallExpectedHours).toBeLessThanOrEqual(run1.overallMaxHours);
  });

  it('handles an empty/idle scenario cleanly with zero restoration windows', () => {
    const idle: SimulationScenario = {
      failedPlantIds: [],
      failedTankIds: [],
      cutEdgeIds: [],
      outageHours: 12,
      availableTankerCount: 4,
      tripsPerTanker: 3,
      targetLitresPerPerson: 15,
    };
    const res = simulateRecoveryTimeline(bundle, idle, nowIso);
    expect(res.hasActiveDisruption).toBe(false);
    expect(res.milestones).toHaveLength(4);
    expect(res.overallExpectedHours).toBe(0);
    expect(res.zoneWindows).toHaveLength(0);
  });

  it('estimates citizen recovery windows for Sadar and Ramnagra zones', () => {
    const sadarIncident = bundle.incidents.find((i) => i.id === 'inc-sadar-chaupati-2026-12-06');
    const sadarZone = bundle.zones.find((z) =>
      sadarIncident?.affectedTankIds.includes(z.tankId),
    );
    expect(sadarZone).toBeDefined();
    if (sadarZone) {
      const est = estimateZoneRecoveryWindow(bundle, sadarZone.id, nowIso, 6);
      expect(est).not.toBeNull();
      expect(est?.sourceMode).toBe('active_incident');
      expect(est?.provenance).toBe('MODEL_OUTPUT');
      expect(est!.minHours).toBeLessThanOrEqual(est!.expectedHours);
      expect(est!.expectedHours).toBeLessThanOrEqual(est!.maxHours);
    }

    const ramnagraZone = bundle.zones.find((z) => {
      const tank = bundle.tanks.find((t) => t.id === z.tankId);
      return tank?.plantId === 'ramnagra';
    });
    expect(ramnagraZone).toBeDefined();
    if (ramnagraZone) {
      const est = estimateZoneRecoveryWindow(bundle, ramnagraZone.id, nowIso, 8, ramnagraScenario);
      expect(est).not.toBeNull();
      expect(est?.sourceMode).toBe('what_if_scenario');
      expect(est?.minHours).toBeLessThanOrEqual(est!.expectedHours);
    }
  });
});

describe('Stage 5: Neighbourhood Water Diary & Formula-Safe Export', () => {
  const bundle = loadSeedBundle();
  const validZoneIds = new Set(bundle.zones.map((z) => z.id));
  const zoneId = bundle.zones[0].id;
  const nowIso = '2026-12-08T10:00:00.000Z';

  it('validates input, tags optional uid, and computes 7d/30d continuity stats', () => {
    const invalid = createWaterDiaryEntry(
      {
        date: 'not-a-date',
        zoneId: 'unknown-zone',
        supplyReceived: true,
        arrivalTime: '25:99',
        durationMinutes: -5,
        pressure: 'extreme',
        visualNote: 'safe',
      },
      nowIso,
      [],
      validZoneIds,
    );
    expect(invalid.ok).toBe(false);

    const e1 = createWaterDiaryEntry(
      {
        date: '2026-12-08',
        zoneId,
        supplyReceived: true,
        arrivalTime: '06:30',
        durationMinutes: 40,
        pressure: 'normal',
        visualNote: 'clear',
        note: 'Normal morning slot',
        uid: 'user-abc-123',
      },
      nowIso,
      [],
      validZoneIds,
    );
    const e2 = createWaterDiaryEntry(
      {
        date: '2026-12-07',
        zoneId,
        supplyReceived: false,
        durationMinutes: 60, // coerced to 0 when supplyReceived is false
        pressure: 'low',
        visualNote: 'muddy',
        note: 'No tap water today',
      },
      nowIso,
      e1.ok ? [e1.entry] : [],
      validZoneIds,
    );
    const e3 = createWaterDiaryEntry(
      {
        date: '2026-11-20', // inside 30d, outside 7d
        zoneId,
        supplyReceived: true,
        arrivalTime: '07:00',
        durationMinutes: 20,
        pressure: 'low',
        visualNote: 'slightly_cloudy',
        note: 'Short cycle',
      },
      nowIso,
      [],
      validZoneIds,
    );

    expect(e1.ok && e2.ok && e3.ok).toBe(true);
    if (!e1.ok || !e2.ok || !e3.ok) return;

    expect(e1.entry.uid).toBe('user-abc-123');
    expect(e1.entry.provenance).toBe('USER_ENTERED');
    expect(e2.entry.durationMinutes).toBe(0);
    expect(e2.entry.pressure).toBe('none');
    expect(e2.entry.visualNote).toBe('not_checked');

    const entries = [e1.entry, e2.entry, e3.entry];
    const stats7 = computeDiaryContinuityStats(entries, nowIso, 7);
    expect(stats7.provenance).toBe('MODEL_OUTPUT');
    expect(stats7.daysLogged).toBe(2);
    expect(stats7.supplyDays).toBe(1);
    expect(stats7.noSupplyDays).toBe(1);
    expect(stats7.avgDurationMinutes).toBe(40);

    const stats30 = computeDiaryContinuityStats(entries, nowIso, 30);
    expect(stats30.daysLogged).toBe(3);
    expect(stats30.supplyDays).toBe(2);
    expect(stats30.noSupplyDays).toBe(1);
    expect(stats30.avgDurationMinutes).toBe(30);
    expect(stats30.lowPressureEntries).toBe(1);
    expect(stats30.cloudyOrMuddyObservations).toBe(1);
  });

  it('neutralizes spreadsheet formula injection in CSV export and recovers from corrupt storage', () => {
    expect(escapeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(escapeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
    expect(escapeCsvCell('@HYPERLINK("http://x")')).toBe(`"'@HYPERLINK(""http://x"")"`);

    const formulaEntry = createWaterDiaryEntry(
      {
        date: '2026-12-08',
        zoneId,
        supplyReceived: true,
        arrivalTime: '06:00',
        durationMinutes: 30,
        pressure: 'low',
        visualNote: 'clear',
        note: '=CMD("evil")',
      },
      nowIso,
    );
    expect(formulaEntry.ok).toBe(true);
    if (formulaEntry.ok) {
      const csv = exportDiaryToCsv([formulaEntry.entry], bundle.zones);
      expect(csv).toContain(`"'=CMD(""evil"")"`);
      const json = JSON.parse(exportDiaryToJson([formulaEntry.entry])) as {
        schema: string;
        entryCount: number;
      };
      expect(json.schema).toBe('aquagrid.waterDiary.v1');
      expect(json.entryCount).toBe(1);
    }

    const corruptStorage = makeMemoryStorage({
      [WATER_DIARY_STORAGE_KEY]: '{not-valid-json[[[',
    });
    expect(loadWaterDiary(corruptStorage)).toEqual([]);
  });
});

describe('Stage 5: Chat Offline Fallback & Dataset Validator', () => {
  const bundle = loadSeedBundle();
  const nowIso = '2026-12-08T06:00:00.000Z';

  it('grounds Sadar/Chaupati and Ramnagra Sep 2026 answers in EN and HI without unsafe claims', () => {
    const sadarEn = buildLocalHelpAnswer('Why is Sadar supply unconfirmed?', bundle, 'en', nowIso);
    expect(sadarEn.sources.length).toBeGreaterThan(0);
    expect(sadarEn.provenances).toContain('VERIFIED_PUBLIC');
    expect(sadarEn.text.toLowerCase()).not.toContain('water available');
    expect(sadarEn.text.toLowerCase()).not.toContain('safe to drink');

    const sadarHi = buildLocalHelpAnswer('सदर आपूर्ति अपुष्ट क्यों है?', bundle, 'hi', nowIso);
    expect(sadarHi.sources.length).toBeGreaterThan(0);
    expect(sadarHi.text).toContain('अपेक्षित');

    const ramEn = buildLocalHelpAnswer('What happened at Ramnagra in Sept 2026?', bundle, 'en', nowIso);
    expect(ramEn.text).toContain('1200 mm');
    expect(ramEn.text).toContain('19');
    expect(ramEn.sources.length).toBeGreaterThanOrEqual(2);
    expect(ramEn.text.toLowerCase()).not.toContain('water available');

    const ramHi = buildLocalHelpAnswer('सितंबर 2026 में रमनगरा में क्या हुआ?', bundle, 'hi', nowIso);
    expect(ramHi.text).toContain('19');
    expect(ramHi.sources.length).toBeGreaterThanOrEqual(2);
  });

  it('validates real public/data/incidents.json and rejects malformed or unsafe URLs', () => {
    const baselineIds = bundle.incidents.map((i) => i.id);
    expect(validateIncidentsDataset(bundle.incidents, baselineIds).valid).toBe(true);
    expect(validateMetaInfo(bundle.meta)).toBe(true);
    expect(validateMetaInfo({ lastSuccessfulRefresh: 'bad-date' } as unknown as MetaInfo)).toBe(false);

    expect(isSafeHttpUrl('https://example.com/news')).toBe(true);
    expect(isSafeHttpUrl('http://example.com/news')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,hi')).toBe(false);

    const badUrlIncident: Incident = {
      ...bundle.incidents[0],
      id: 'inc-bad-url',
      sources: [
        {
          name: 'Bad Source',
          url: 'javascript:alert(1)',
          publishedAt: '2026-12-07T00:00:00.000Z',
        },
      ],
    };
    expect(validateIncidentRecord(badUrlIncident).length).toBeGreaterThan(0);

    // Duplicate ID rejected
    const dupCheck = validateIncidentsDataset(
      [bundle.incidents[0], bundle.incidents[0]],
      baselineIds,
    );
    expect(dupCheck.valid).toBe(false);
    expect(dupCheck.issues.some((i) => i.message.includes('Duplicate incident id'))).toBe(true);

    // Missing required baseline ID rejected
    const missingCheck = validateIncidentsDataset(bundle.incidents.slice(1), baselineIds);
    expect(missingCheck.valid).toBe(false);
    expect(missingCheck.issues.some((i) => i.message.includes('Required historical incident'))).toBe(
      true,
    );
  });
});
