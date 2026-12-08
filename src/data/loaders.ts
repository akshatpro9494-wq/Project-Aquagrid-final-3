import type {
  DatasetBundle,
  Edge,
  Incident,
  MetaInfo,
  Plant,
  Tank,
  Tanker,
  Zone,
} from './types';

async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`Failed to load ${path}: ${response.status} ${response.statusText}`);
  }
  return (await response.json()) as T;
}

export async function loadPlants(basePath = '/data'): Promise<Plant[]> {
  return fetchJson<Plant[]>(`${basePath}/plants.json`);
}

export async function loadTanks(basePath = '/data'): Promise<Tank[]> {
  return fetchJson<Tank[]>(`${basePath}/tanks.json`);
}

export async function loadZones(basePath = '/data'): Promise<Zone[]> {
  return fetchJson<Zone[]>(`${basePath}/zones.json`);
}

export async function loadEdges(basePath = '/data'): Promise<Edge[]> {
  return fetchJson<Edge[]>(`${basePath}/edges.json`);
}

export async function loadIncidents(basePath = '/data'): Promise<Incident[]> {
  return fetchJson<Incident[]>(`${basePath}/incidents.json`);
}

export async function loadTankers(basePath = '/data'): Promise<Tanker[]> {
  return fetchJson<Tanker[]>(`${basePath}/tankers.json`);
}

export async function loadMeta(basePath = '/data'): Promise<MetaInfo> {
  return fetchJson<MetaInfo>(`${basePath}/meta.json`);
}

export async function loadDatasetBundle(basePath = '/data'): Promise<DatasetBundle> {
  const [plants, tanks, zones, edges, incidents, tankers, meta] = await Promise.all([
    loadPlants(basePath),
    loadTanks(basePath),
    loadZones(basePath),
    loadEdges(basePath),
    loadIncidents(basePath),
    loadTankers(basePath),
    loadMeta(basePath),
  ]);

  return { plants, tanks, zones, edges, incidents, tankers, meta };
}
