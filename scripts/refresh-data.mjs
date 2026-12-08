#!/usr/bin/env node
/**
 * AquaGrid 24-hour public incident refresh script (Node 20+, zero extra deps).
 *
 * Usage:
 *   node scripts/refresh-data.mjs
 *   node scripts/refresh-data.mjs --dry-run
 *
 * Safety rules:
 * - Never deletes or overwrites verified historical baseline incidents in public/data/incidents.json.
 * - Validates every candidate record (including strict http/https source URLs) before writing.
 * - Never copies full copyrighted news article bodies; stores only short factual paraphrases + citation.
 * - If all feeds fail or validation fails, leaves public/data/incidents.json untouched and does NOT
 *   advance meta.lastSuccessfulRefresh.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'public', 'data');

const USER_AGENT = 'AquaGrid-Jabalpur-Refresh/1.0 (+civic-water-decision-support)';
const FETCH_TIMEOUT_MS = 10_000;
const MAX_RSS_BYTES = 1_500_000;
const VALID_PROVENANCES = new Set([
  'VERIFIED_PUBLIC',
  'PUBLIC_OLD',
  'USER_ENTERED',
  'SYNTHETIC',
  'MODEL_OUTPUT',
]);

const RSS_FEEDS = [
  {
    id: 'google-news-en',
    lang: 'en',
    url: 'https://news.google.com/rss/search?q=Jabalpur+%22water+supply%22+OR+Ramnagra+OR+%22pipeline+leak%22+OR+%22water+tank%22+when%3A14d&hl=en-IN&gl=IN&ceid=IN%3Aen',
  },
  {
    id: 'google-news-hi',
    lang: 'hi',
    url: 'https://news.google.com/rss/search?q=%E0%A4%9C%E0%A4%AC%E0%A4%B2%E0%A4%AA%E0%A5%81%E0%A4%B0+%E0%A4%9C%E0%A4%B2+%E0%A4%86%E0%A4%AA%E0%A5%82%E0%A4%B0%E0%A5%8D%E0%A4%A4%E0%A4%BF+OR+%E0%A4%AA%E0%A4%BE%E0%A4%87%E0%A4%AA%E0%A4%B2%E0%A4%BE%E0%A4%87%E0%A4%A8+OR+%E0%A4%B0%E0%A4%AE%E0%A4%A8%E0%A4%97%E0%A4%B0%E0%A4%BE+when%3A14d&hl=hi&gl=IN&ceid=IN%3Ahi',
  },
];

const CITY_KEYWORDS = ['jabalpur', 'जबलपुर'];

const DISRUPTION_KEYWORDS = [
  'water supply',
  'outage',
  'shutdown',
  'suspended',
  'disrupted',
  'no water',
  'leak',
  'leakage',
  'burst',
  'valve',
  'repair',
  'pipeline',
  'rising main',
  'empty tank',
  'tanks empty',
  'tanker',
  'पानी',
  'जल आपूर्ति',
  'जलापूर्ति',
  'कटौती',
  'रिसाव',
  'लीकेज',
  'पाइपलाइन',
  'टंकी',
  'टंकियां',
  'वाल्व',
  'बाधित',
  'सप्लाई बंद',
  'टैंकर',
];

const EXTRA_PLACE_ALIASES = [
  { keywords: ['sadar', 'सदर', 'cantonment', 'कैंट', 'chaupati', 'चौपाटी'], tankIds: ['sadar'] },
  { keywords: ['ramnagra', 'रमनगरा', 'रामनगरा'], plantIds: ['ramnagra'] },
  { keywords: ['lalpur', 'लालपुर'], plantIds: ['lalpur-01', 'lalpur-02'] },
  { keywords: ['ranjhi', 'रांझी'], plantIds: ['ranjhi'] },
  { keywords: ['bhongadwar', 'भोंगाद्वार', 'pariyat', 'परियट'], plantIds: ['bhongadwar'] },
];

export function isSafeHttpUrl(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function decodeXmlEntities(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

export function stripHtml(input) {
  return decodeXmlEntities(input)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(re);
  return match ? match[1] : '';
}

export function parseRssItems(xml) {
  if (typeof xml !== 'string' || xml.length === 0) return [];
  const items = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRe.exec(xml)) !== null) {
    const block = match[1];
    const title = stripHtml(extractTag(block, 'title'));
    const rawLink = stripHtml(extractTag(block, 'link'));
    const pubDate = stripHtml(extractTag(block, 'pubDate'));
    const sourceName = stripHtml(extractTag(block, 'source')) || 'Public News Feed';

    if (!title || !isSafeHttpUrl(rawLink)) continue;

    const parsedDate = Date.parse(pubDate);
    const publishedAt = Number.isFinite(parsedDate)
      ? new Date(parsedDate).toISOString()
      : null;
    if (!publishedAt) continue;

    items.push({
      title,
      url: rawLink,
      publishedAt,
      sourceName,
    });
  }
  return items;
}

function isIsoDateString(raw) {
  return typeof raw === 'string' && raw.length >= 10 && Number.isFinite(Date.parse(raw));
}

function isLocalizedText(raw) {
  return (
    Boolean(raw) &&
    typeof raw === 'object' &&
    typeof raw.en === 'string' &&
    raw.en.trim().length > 0 &&
    typeof raw.hi === 'string' &&
    raw.hi.trim().length > 0
  );
}

function isStringArray(raw) {
  return Array.isArray(raw) && raw.every((item) => typeof item === 'string' && item.length > 0);
}

export function validateIncidentRecord(raw, pathPrefix = 'incident') {
  const issues = [];
  if (!raw || typeof raw !== 'object') {
    issues.push({ path: pathPrefix, message: 'Record must be a non-null object.' });
    return issues;
  }
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) {
    issues.push({ path: `${pathPrefix}.id`, message: 'id must be a non-empty string.' });
  }
  if (!isLocalizedText(raw.title)) {
    issues.push({ path: `${pathPrefix}.title`, message: 'title must have non-empty en and hi.' });
  }
  if (!isLocalizedText(raw.summary)) {
    issues.push({
      path: `${pathPrefix}.summary`,
      message: 'summary must have non-empty en and hi.',
    });
  }
  if (typeof raw.cause !== 'string' || raw.cause.trim().length === 0) {
    issues.push({ path: `${pathPrefix}.cause`, message: 'cause must be a non-empty string.' });
  }
  if (!isStringArray(raw.affectedPlantIds)) {
    issues.push({
      path: `${pathPrefix}.affectedPlantIds`,
      message: 'affectedPlantIds must be string[].',
    });
  }
  if (!isStringArray(raw.affectedTankIds)) {
    issues.push({
      path: `${pathPrefix}.affectedTankIds`,
      message: 'affectedTankIds must be string[].',
    });
  }
  if (!isIsoDateString(raw.startedAt)) {
    issues.push({ path: `${pathPrefix}.startedAt`, message: 'startedAt must be valid ISO date.' });
  }
  if (!isIsoDateString(raw.lastReportedAt)) {
    issues.push({
      path: `${pathPrefix}.lastReportedAt`,
      message: 'lastReportedAt must be valid ISO date.',
    });
  }
  if (raw.expectedRestoreAt !== null && !isIsoDateString(raw.expectedRestoreAt)) {
    issues.push({
      path: `${pathPrefix}.expectedRestoreAt`,
      message: 'expectedRestoreAt must be null or valid ISO date.',
    });
  }
  if (raw.restoredAt !== null && !isIsoDateString(raw.restoredAt)) {
    issues.push({
      path: `${pathPrefix}.restoredAt`,
      message: 'restoredAt must be null or valid ISO date.',
    });
  }
  if (!Array.isArray(raw.sources) || raw.sources.length === 0) {
    issues.push({
      path: `${pathPrefix}.sources`,
      message: 'sources must be a non-empty citation array.',
    });
  } else {
    raw.sources.forEach((src, i) => {
      if (!src || typeof src !== 'object') {
        issues.push({ path: `${pathPrefix}.sources[${i}]`, message: 'source must be object.' });
        return;
      }
      if (typeof src.name !== 'string' || src.name.trim().length === 0) {
        issues.push({ path: `${pathPrefix}.sources[${i}].name`, message: 'missing source name.' });
      }
      if (!isSafeHttpUrl(src.url)) {
        issues.push({
          path: `${pathPrefix}.sources[${i}].url`,
          message: 'source url must be http(s).',
        });
      }
      if (!isIsoDateString(src.publishedAt)) {
        issues.push({
          path: `${pathPrefix}.sources[${i}].publishedAt`,
          message: 'source publishedAt must be valid ISO date.',
        });
      }
    });
  }
  if (typeof raw.provenance !== 'string' || !VALID_PROVENANCES.has(raw.provenance)) {
    issues.push({ path: `${pathPrefix}.provenance`, message: 'invalid provenance tag.' });
  }
  return issues;
}

export function validateIncidentsDataset(raw, requiredIds = []) {
  if (!Array.isArray(raw)) {
    return { valid: false, issues: [{ path: 'incidents', message: 'Dataset must be an array.' }] };
  }
  const issues = [];
  const seen = new Set();
  raw.forEach((item, idx) => {
    issues.push(...validateIncidentRecord(item, `incidents[${idx}]`));
    if (item && typeof item === 'object' && typeof item.id === 'string') {
      if (seen.has(item.id)) {
        issues.push({ path: `incidents[${idx}].id`, message: `Duplicate id: ${item.id}` });
      }
      seen.add(item.id);
    }
  });
  for (const id of requiredIds) {
    if (!seen.has(id)) {
      issues.push({ path: 'incidents', message: `Required baseline incident missing: ${id}` });
    }
  }
  return { valid: issues.length === 0, issues };
}

function classifyCause(textLower) {
  if (textLower.includes('valve') || textLower.includes('वाल्व')) return 'valve_repair';
  if (
    textLower.includes('power') ||
    textLower.includes('बिजली') ||
    textLower.includes('electricity') ||
    textLower.includes('feeder')
  ) {
    return 'power_shutdown';
  }
  if (
    textLower.includes('excavat') ||
    textLower.includes('drill') ||
    textLower.includes('खुदाई') ||
    textLower.includes('बोरिंग')
  ) {
    return 'excavation_damage';
  }
  if (
    textLower.includes('leak') ||
    textLower.includes('burst') ||
    textLower.includes('रिसाव') ||
    textLower.includes('लीकेज') ||
    textLower.includes('फूट')
  ) {
    return 'pipeline_leak';
  }
  return 'scheduled_maintenance';
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
}

function isDisruptionRelevant(headline) {
  const lower = headline.toLowerCase();
  const mentionsCity =
    CITY_KEYWORDS.some((kw) => lower.includes(kw)) ||
    EXTRA_PLACE_ALIASES.some((entry) => entry.keywords.some((kw) => lower.includes(kw)));
  const mentionsDisruption = DISRUPTION_KEYWORDS.some((kw) => lower.includes(kw));
  return mentionsCity && mentionsDisruption;
}

function matchNetworkEntities(headline, plants, tanks, zones) {
  const lower = headline.toLowerCase();
  const plantIds = new Set();
  const tankIds = new Set();

  for (const alias of EXTRA_PLACE_ALIASES) {
    if (alias.keywords.some((kw) => lower.includes(kw))) {
      for (const pid of alias.plantIds ?? []) {
        if (plants.some((p) => p.id === pid)) plantIds.add(pid);
      }
      for (const tid of alias.tankIds ?? []) {
        if (tanks.some((t) => t.id === tid)) tankIds.add(tid);
      }
    }
  }

  for (const plant of plants) {
    const names = [plant.name?.en, plant.name?.hi, plant.id.replace(/-/g, ' ')].filter(Boolean);
    if (names.some((n) => n.length >= 4 && lower.includes(n.toLowerCase()))) {
      plantIds.add(plant.id);
    }
  }

  for (const tank of tanks) {
    const names = [tank.name?.en, tank.name?.hi].filter(Boolean);
    if (names.some((n) => n.length >= 4 && lower.includes(n.toLowerCase()))) {
      tankIds.add(tank.id);
    }
  }

  for (const zone of zones) {
    const names = [zone.name?.en, zone.name?.hi].filter(Boolean);
    if (names.some((n) => n.length >= 4 && lower.includes(n.toLowerCase()))) {
      if (zone.tankId && tanks.some((t) => t.id === zone.tankId)) {
        tankIds.add(zone.tankId);
      }
    }
  }

  return {
    affectedPlantIds: [...plantIds],
    affectedTankIds: [...tankIds],
  };
}

function buildParaphrasedIncident(item, plants, tanks, zones) {
  const matches = matchNetworkEntities(item.title, plants, tanks, zones);
  // Only promote candidates that map to at least one known plant or overhead tank in Jabalpur.
  if (matches.affectedPlantIds.length === 0 && matches.affectedTankIds.length === 0) {
    return null;
  }

  const datePrefix = item.publishedAt.slice(0, 10);
  const cause = classifyCause(item.title.toLowerCase());
  const areaLabelsEn = [
    ...matches.affectedPlantIds.map((id) => plants.find((p) => p.id === id)?.name?.en ?? id),
    ...matches.affectedTankIds.map((id) => tanks.find((t) => t.id === id)?.name?.en ?? id),
  ].slice(0, 4);
  const areaLabelsHi = [
    ...matches.affectedPlantIds.map((id) => plants.find((p) => p.id === id)?.name?.hi ?? id),
    ...matches.affectedTankIds.map((id) => tanks.find((t) => t.id === id)?.name?.hi ?? id),
  ].slice(0, 4);

  const areaSlug = slugify(areaLabelsEn[0] || 'jabalpur') || 'jabalpur';
  const id = `inc-auto-${areaSlug}-${cause.replace(/_/g, '-')}-${datePrefix}`;

  const causeLabelEn = cause.replace(/_/g, ' ');
  const causeLabelHiMap = {
    valve_repair: 'वाल्व मरम्मत',
    power_shutdown: 'बिजली आपूर्ति बंद',
    excavation_damage: 'खुदाई से पाइपलाइन क्षति',
    pipeline_leak: 'पाइपलाइन रिसाव',
    scheduled_maintenance: 'आपूर्ति रखरखाव',
  };
  const causeLabelHi = causeLabelHiMap[cause] || 'आपूर्ति व्यवधान';

  return {
    id,
    title: {
      en: `${areaLabelsEn[0]}: Reported water supply disruption (${datePrefix})`,
      hi: `${areaLabelsHi[0]}: जल आपूर्ति व्यवधान की सूचना (${datePrefix})`,
    },
    summary: {
      en: `Automated feed paraphrase: ${item.sourceName} reported a ${causeLabelEn}-related water supply disruption referencing ${areaLabelsEn.join(', ')} on ${datePrefix}. Open the cited report for full details.`,
      hi: `स्वचालित समाचार सारांश: ${item.sourceName} ने ${datePrefix} को ${areaLabelsHi.join(', ')} से संबंधित ${causeLabelHi} के कारण जल आपूर्ति व्यवधान की सूचना दी। पूर्ण विवरण के लिए स्रोत लिंक देखें।`,
    },
    cause,
    affectedPlantIds: matches.affectedPlantIds,
    affectedTankIds: matches.affectedTankIds,
    startedAt: item.publishedAt,
    lastReportedAt: item.publishedAt,
    expectedRestoreAt: null,
    restoredAt: null,
    sources: [
      {
        name: item.sourceName.slice(0, 80),
        url: item.url,
        publishedAt: item.publishedAt,
      },
    ],
    provenance: 'VERIFIED_PUBLIC',
  };
}

async function readJson(filePath, fallback = null) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    if (fallback !== null) return fallback;
    throw error;
  }
}

async function fetchRssFeed(feed) {
  const response = await fetch(feed.url, {
    method: 'GET',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${feed.id}`);
  }

  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_RSS_BYTES) {
    throw new Error(`Feed ${feed.id} exceeded ${MAX_RSS_BYTES} byte safety cap`);
  }
  return parseRssItems(text);
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  const attemptedAt = new Date().toISOString();

  const [plants, tanks, zones, existingIncidents, existingMeta, overrides] = await Promise.all([
    readJson(path.join(DATA_DIR, 'plants.json')),
    readJson(path.join(DATA_DIR, 'tanks.json')),
    readJson(path.join(DATA_DIR, 'zones.json')),
    readJson(path.join(DATA_DIR, 'incidents.json')),
    readJson(path.join(DATA_DIR, 'meta.json')),
    readJson(path.join(DATA_DIR, 'manual-overrides.json'), {
      schemaVersion: 1,
      pinnedIncidents: [],
      restoredOverrides: {},
      suppressedIds: [],
      suppressedUrls: [],
    }),
  ]);

  const baselineIds = existingIncidents.map((inc) => inc.id);
  const existingCheck = validateIncidentsDataset(existingIncidents, baselineIds);
  if (!existingCheck.valid) {
    console.error('[refresh-data] Existing incidents.json failed validation:', existingCheck.issues);
    process.exitCode = 1;
    return;
  }

  const fetchedItems = [];
  let succeededFeeds = 0;
  const feedErrors = [];

  for (const feed of RSS_FEEDS) {
    try {
      const items = await fetchRssFeed(feed);
      succeededFeeds += 1;
      fetchedItems.push(...items);
      console.log(`[refresh-data] ${feed.id}: fetched ${items.length} RSS items.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      feedErrors.push(`${feed.id}: ${message}`);
      console.warn(`[refresh-data] Warning: ${feed.id} failed (${message}).`);
    }
  }

  if (succeededFeeds === 0) {
    console.warn(
      '[refresh-data] All public feeds were unreachable. Preserving existing public/data/incidents.json and meta.lastSuccessfulRefresh without changes.',
    );
    console.log(
      `[refresh-data] Summary: dryRun=${isDryRun}, feedsOk=0/${RSS_FEEDS.length}, existingIncidents=${existingIncidents.length}, added=0, errors="${feedErrors.join('; ')}"`,
    );
    return;
  }

  const suppressedIds = new Set(Array.isArray(overrides.suppressedIds) ? overrides.suppressedIds : []);
  const suppressedUrls = new Set(
    Array.isArray(overrides.suppressedUrls) ? overrides.suppressedUrls : [],
  );
  const restoredOverrides =
    overrides.restoredOverrides && typeof overrides.restoredOverrides === 'object'
      ? overrides.restoredOverrides
      : {};

  const merged = existingIncidents.map((inc) => {
    const overrideRestore = restoredOverrides[inc.id];
    if (typeof overrideRestore === 'string' && isIsoDateString(overrideRestore)) {
      return { ...inc, restoredAt: overrideRestore };
    }
    return inc;
  });

  const knownIds = new Set(merged.map((inc) => inc.id));
  const knownUrls = new Set(
    merged.flatMap((inc) => (Array.isArray(inc.sources) ? inc.sources.map((s) => s.url) : [])),
  );

  let addedCount = 0;

  // Apply validated pinned manual override incidents first.
  if (Array.isArray(overrides.pinnedIncidents)) {
    for (const pinned of overrides.pinnedIncidents) {
      if (!pinned || typeof pinned !== 'object' || knownIds.has(pinned.id)) continue;
      if (validateIncidentRecord(pinned).length === 0) {
        merged.push(pinned);
        knownIds.add(pinned.id);
        for (const s of pinned.sources) knownUrls.add(s.url);
        addedCount += 1;
      }
    }
  }

  for (const item of fetchedItems) {
    if (knownUrls.has(item.url) || suppressedUrls.has(item.url)) continue;
    if (!isDisruptionRelevant(item.title)) continue;

    const candidate = buildParaphrasedIncident(item, plants, tanks, zones);
    if (!candidate) continue;
    if (knownIds.has(candidate.id) || suppressedIds.has(candidate.id)) continue;

    const candidateIssues = validateIncidentRecord(candidate);
    if (candidateIssues.length > 0) continue;

    merged.push(candidate);
    knownIds.add(candidate.id);
    knownUrls.add(item.url);
    addedCount += 1;
  }

  const validation = validateIncidentsDataset(merged, baselineIds);
  if (!validation.valid) {
    console.error('[refresh-data] Merged dataset failed validation; aborting write:', validation.issues);
    process.exitCode = 1;
    return;
  }

  const feedStatus = succeededFeeds === RSS_FEEDS.length ? 'ok' : 'partial';
  const nextMeta = {
    ...existingMeta,
    lastSuccessfulRefresh: attemptedAt,
    lastAttemptedRefresh: attemptedAt,
    feedStatus,
    feedDetails:
      feedErrors.length > 0
        ? `${succeededFeeds}/${RSS_FEEDS.length} feeds succeeded (${feedErrors.join('; ')})`
        : `${succeededFeeds}/${RSS_FEEDS.length} feeds succeeded`,
  };

  if (isDryRun) {
    console.log(
      `[refresh-data] Dry run complete (no files written): feedsOk=${succeededFeeds}/${RSS_FEEDS.length}, totalIncidents=${merged.length}, newCandidates=${addedCount}, status=${feedStatus}`,
    );
    return;
  }

  await fs.writeFile(
    path.join(DATA_DIR, 'incidents.json'),
    `${JSON.stringify(merged, null, 2)}\n`,
    'utf8',
  );
  await fs.writeFile(
    path.join(DATA_DIR, 'meta.json'),
    `${JSON.stringify(nextMeta, null, 2)}\n`,
    'utf8',
  );

  console.log(
    `[refresh-data] Updated datasets: feedsOk=${succeededFeeds}/${RSS_FEEDS.length}, totalIncidents=${merged.length}, added=${addedCount}, status=${feedStatus}`,
  );
}

const isDirectInvocation =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectInvocation) {
  main().catch((error) => {
    console.error('[refresh-data] Unexpected error:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
