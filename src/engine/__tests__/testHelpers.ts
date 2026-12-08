import fs from 'node:fs';
import path from 'node:path';
import type {
  DatasetBundle,
  Edge,
  Incident,
  MetaInfo,
  Plant,
  Tank,
  Tanker,
  Zone,
} from '../../data/types';

const DATA_DIR = path.resolve(process.cwd(), 'public/data');

function readJson<T>(filename: string): T {
  const raw = fs.readFileSync(path.join(DATA_DIR, filename), 'utf8');
  return JSON.parse(raw) as T;
}

export function loadSeedDataset(): DatasetBundle {
  return {
    plants: readJson<Plant[]>('plants.json'),
    tanks: readJson<Tank[]>('tanks.json'),
    zones: readJson<Zone[]>('zones.json'),
    edges: readJson<Edge[]>('edges.json'),
    incidents: readJson<Incident[]>('incidents.json'),
    tankers: readJson<Tanker[]>('tankers.json'),
    meta: readJson<MetaInfo>('meta.json'),
  };
}
