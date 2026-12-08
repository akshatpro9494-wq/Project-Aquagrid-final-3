import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  Edge,
  Incident,
  MetaInfo,
  Plant,
  Provenance,
  Tank,
  Tanker,
  Zone,
} from './types';

const DATA_DIR = path.resolve(process.cwd(), 'public/data');

const VALID_PROVENANCES: ReadonlySet<Provenance> = new Set([
  'VERIFIED_PUBLIC',
  'PUBLIC_OLD',
  'USER_ENTERED',
  'SYNTHETIC',
  'MODEL_OUTPUT',
]);

function readSeed<T>(filename: string): T {
  const raw = fs.readFileSync(path.join(DATA_DIR, filename), 'utf8');
  return JSON.parse(raw) as T;
}

describe('seed data integrity', () => {
  const plants = readSeed<Plant[]>('plants.json');
  const tanks = readSeed<Tank[]>('tanks.json');
  const zones = readSeed<Zone[]>('zones.json');
  const edges = readSeed<Edge[]>('edges.json');
  const incidents = readSeed<Incident[]>('incidents.json');
  const tankers = readSeed<Tanker[]>('tankers.json');
  const meta = readSeed<MetaInfo>('meta.json');

  it('every record carries a valid provenance value', () => {
    for (const plant of plants) {
      expect(VALID_PROVENANCES.has(plant.provenance)).toBe(true);
    }
    for (const tank of tanks) {
      expect(VALID_PROVENANCES.has(tank.provenance)).toBe(true);
    }
    for (const zone of zones) {
      expect(VALID_PROVENANCES.has(zone.provenance)).toBe(true);
      expect(zone.vulnerability).toBeGreaterThanOrEqual(1);
      expect(zone.essentialService).toBeGreaterThanOrEqual(1);
    }
    for (const edge of edges) {
      expect(VALID_PROVENANCES.has(edge.provenance)).toBe(true);
    }
    for (const incident of incidents) {
      expect(VALID_PROVENANCES.has(incident.provenance)).toBe(true);
    }
    for (const tanker of tankers) {
      expect(VALID_PROVENANCES.has(tanker.provenance)).toBe(true);
    }
    expect(typeof meta.lastSuccessfulRefresh).toBe('string');
  });

  it('every tank, zone, edge, and incident reference resolves to a valid record', () => {
    const plantIds = new Set(plants.map((p) => p.id));
    const tankIds = new Set(tanks.map((t) => t.id));
    const zoneIds = new Set(zones.map((z) => z.id));
    const nodeIds = new Set([...plantIds, ...tankIds, ...zoneIds]);

    for (const tank of tanks) {
      if (tank.plantId !== null) {
        expect(plantIds.has(tank.plantId)).toBe(true);
      }
    }

    expect(zones.length).toBe(tanks.length);
    for (const zone of zones) {
      expect(tankIds.has(zone.tankId)).toBe(true);
    }

    for (const edge of edges) {
      expect(nodeIds.has(edge.from)).toBe(true);
      expect(nodeIds.has(edge.to)).toBe(true);
    }

    for (const incident of incidents) {
      for (const plantId of incident.affectedPlantIds) {
        expect(plantIds.has(plantId)).toBe(true);
      }
      for (const tankId of incident.affectedTankIds) {
        expect(tankIds.has(tankId)).toBe(true);
      }
    }

    expect(tankers.length).toBe(4);
  });
});
