import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import en from './en.json';
import hi from './hi.json';
import type { DatasetBundle } from '../data/types';
import { buildLocalHelpAnswer } from '../features/chat/localHelp';

function collectShapeKeys(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) {
    const keys = [`${prefix}[len=${value.length}]`];
    value.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        keys.push(...collectShapeKeys(item, `${prefix}[${idx}]`));
      }
    });
    return keys;
  }
  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .flatMap((k) => {
        const next = prefix ? `${prefix}.${k}` : k;
        return collectShapeKeys((value as Record<string, unknown>)[k], next);
      });
  }
  return [prefix];
}

function loadSeedBundle(): DatasetBundle {
  const dir = path.resolve(process.cwd(), 'public/data');
  const read = <T,>(file: string): T =>
    JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as T;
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

describe('i18n dictionaries (EN / HI)', () => {
  it('have identical nested key structure and array lengths', () => {
    expect(collectShapeKeys(hi)).toEqual(collectShapeKeys(en));
  });

  it('never label any status as "water available"', () => {
    const statusText = JSON.stringify(en.status).toLowerCase();
    expect(statusText).not.toContain('water available');
  });
});

describe('buildLocalHelpAnswer (offline chat shell)', () => {
  const bundle = loadSeedBundle();
  const nowIso = '2026-12-08T06:00:00.000Z';

  it('answers Sadar/Chaupati query with derived unconfirmed status and citation', () => {
    const res = buildLocalHelpAnswer('Why is Sadar supply unconfirmed?', bundle, 'en', nowIso);
    expect(res.text.toLowerCase()).toContain('unconfirmed');
    expect(res.provenances).toContain('VERIFIED_PUBLIC');
    expect(res.sources.length).toBeGreaterThan(0);
  });

  it('answers Ramnagra Sep 2026 query in Hindi with verified sources', () => {
    const res = buildLocalHelpAnswer('सितंबर 2026 में रमनगरा में क्या हुआ?', bundle, 'hi', nowIso);
    expect(res.text.length).toBeGreaterThan(20);
    expect(res.provenances).toContain('VERIFIED_PUBLIC');
    expect(res.sources.length).toBeGreaterThan(0);
  });

  it('answers tanker priority formula query with MODEL_OUTPUT provenance', () => {
    const res = buildLocalHelpAnswer('How are tankers prioritized?', bundle, 'en', nowIso);
    expect(res.provenances).toContain('MODEL_OUTPUT');
  });

  it('answers data reliability query transparently', () => {
    const res = buildLocalHelpAnswer('How reliable is this data?', bundle, 'en', nowIso);
    expect(res.provenances).toContain('VERIFIED_PUBLIC');
    expect(res.provenances).toContain('SYNTHETIC');
  });
});
