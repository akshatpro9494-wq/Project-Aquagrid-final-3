import { readFile } from 'node:fs/promises';
import path from 'node:path';

interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  socket?: { remoteAddress?: string };
}

interface ApiResponse {
  status(code: number): ApiResponse;
  setHeader(name: string, value: string): ApiResponse;
  json(payload: unknown): void;
}

interface IncomingHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface IncidentSourceRecord {
  name: string;
  url: string;
  publishedAt: string;
}

interface IncidentRecord {
  id: string;
  title: { en: string; hi: string };
  summary: { en: string; hi: string };
  cause: string;
  affectedPlantIds: string[];
  affectedTankIds: string[];
  startedAt: string;
  lastReportedAt: string;
  expectedRestoreAt: string | null;
  restoredAt: string | null;
  sources: IncidentSourceRecord[];
  provenance: string;
}

interface PlantRecord {
  id: string;
  name: { en: string; hi: string };
  capacityMld: number;
  provenance: string;
}

interface TankRecord {
  id: string;
  name: { en: string; hi: string };
  plantId: string | null;
  syntheticCapacityMl: number;
  coordAccuracy: string;
  provenance: string;
}

interface MetaRecord {
  lastSuccessfulRefresh: string;
}

interface CachedGrounding {
  loadedAt: number;
  plants: PlantRecord[];
  tanks: TankRecord[];
  incidents: IncidentRecord[];
  meta: MetaRecord;
}

const DEFAULT_ANTHROPIC_BASE = 'https://api.anthropic.com';
const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-4-20250514';
const MAX_PAYLOAD_BYTES = 12 * 1024;
const MAX_MESSAGE_CHARS = 1200;
const MAX_HISTORY_TURNS = 8;
const MAX_TURN_CHARS = 800;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 15;
const GROUNDING_TTL_MS = 5 * 60_000;

const ipBuckets = new Map<string, number[]>();
let cachedGrounding: CachedGrounding | null = null;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }
  // IPv4 literal checks for loopback, RFC1918 private, and link-local metadata ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // IPv6 loopback / unique-local / link-local
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
    return true;
  }
  return false;
}

/**
 * Normalize an Anthropic or third-party Anthropic-compatible gateway base URL
 * to its `/v1/messages` endpoint, allowing only public `https:` origins.
 */
export function normalizeAnthropicMessagesUrl(rawBase: string | undefined): string | null {
  const trimmed = (rawBase ?? '').trim();
  const base = trimmed.length > 0 ? trimmed : DEFAULT_ANTHROPIC_BASE;
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || isPrivateOrBlockedHost(parsed.hostname)) {
    return null;
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  if (cleanPath.endsWith('/v1/messages')) {
    parsed.pathname = cleanPath;
  } else if (cleanPath.endsWith('/v1')) {
    parsed.pathname = `${cleanPath}/messages`;
  } else {
    parsed.pathname = `${cleanPath}/v1/messages`;
  }
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

function getClientIp(req: ApiRequest): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].split(',')[0].trim().slice(0, 64);
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim().length > 0) {
    return realIp.trim().slice(0, 64);
  }
  return req.socket?.remoteAddress?.slice(0, 64) || 'unknown';
}

function checkRateLimit(ip: string, nowMs: number): boolean {
  // Periodic eviction of stale buckets to avoid unbounded memory growth.
  if (ipBuckets.size > 500) {
    for (const [key, stamps] of ipBuckets.entries()) {
      const fresh = stamps.filter((t) => nowMs - t < RATE_LIMIT_WINDOW_MS);
      if (fresh.length === 0) ipBuckets.delete(key);
      else ipBuckets.set(key, fresh);
    }
  }
  const existing = ipBuckets.get(ip) ?? [];
  const recent = existing.filter((t) => nowMs - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipBuckets.set(ip, recent);
    return false;
  }
  recent.push(nowMs);
  ipBuckets.set(ip, recent);
  return true;
}

async function loadGroundingFromDisk(nowMs: number): Promise<CachedGrounding | null> {
  if (cachedGrounding && nowMs - cachedGrounding.loadedAt < GROUNDING_TTL_MS) {
    return cachedGrounding;
  }
  try {
    const dataDir = path.resolve(process.cwd(), 'public', 'data');
    const [plantsRaw, tanksRaw, incidentsRaw, metaRaw] = await Promise.all([
      readFile(path.join(dataDir, 'plants.json'), 'utf8'),
      readFile(path.join(dataDir, 'tanks.json'), 'utf8'),
      readFile(path.join(dataDir, 'incidents.json'), 'utf8'),
      readFile(path.join(dataDir, 'meta.json'), 'utf8'),
    ]);
    cachedGrounding = {
      loadedAt: nowMs,
      plants: JSON.parse(plantsRaw) as PlantRecord[],
      tanks: JSON.parse(tanksRaw) as TankRecord[],
      incidents: JSON.parse(incidentsRaw) as IncidentRecord[],
      meta: JSON.parse(metaRaw) as MetaRecord,
    };
    return cachedGrounding;
  } catch {
    return null;
  }
}

function buildSystemPrompt(
  language: 'en' | 'hi',
  grounding: CachedGrounding | null,
  clientContextSummary: string | null,
): string {
  const langInstruction =
    language === 'hi'
      ? 'Respond in clear, natural Hindi (Devanagari script). Keep technical provenance tags (VERIFIED_PUBLIC, SYNTHETIC, MODEL_OUTPUT) verbatim in English capitals.'
      : 'Respond in clear, concise, restrained English. Keep provenance tags (VERIFIED_PUBLIC, SYNTHETIC, MODEL_OUTPUT) explicit when citing figures.';

  const factsBlock = grounding
    ? JSON.stringify({
        lastSuccessfulRefresh: grounding.meta.lastSuccessfulRefresh,
        plants: grounding.plants.map((p) => ({
          id: p.id,
          name: p.name.en,
          capacityMld: p.capacityMld,
          provenance: p.provenance,
        })),
        tankSummary: {
          totalTanks: grounding.tanks.length,
          unmappedUpstreamTanks: grounding.tanks
            .filter((t) => t.plantId === null)
            .map((t) => t.name.en),
          tanks: grounding.tanks.map((t) => ({
            id: t.id,
            name: t.name.en,
            plantId: t.plantId,
            syntheticCapacityMl: t.syntheticCapacityMl,
            provenance: t.provenance,
          })),
        },
        incidents: grounding.incidents.map((inc) => ({
          id: inc.id,
          title: inc.title.en,
          summary: inc.summary.en,
          cause: inc.cause,
          affectedPlantIds: inc.affectedPlantIds,
          affectedTankIds: inc.affectedTankIds,
          startedAt: inc.startedAt,
          lastReportedAt: inc.lastReportedAt,
          expectedRestoreAt: inc.expectedRestoreAt,
          restoredAt: inc.restoredAt,
          provenance: inc.provenance,
          sources: inc.sources.map((s) => ({ name: s.name, publishedAt: s.publishedAt })),
        })),
      })
    : clientContextSummary || 'No dataset snapshot available.';

  return [
    'You are the grounded civic water-disruption helper for AquaGrid (Jabalpur, India).',
    langInstruction,
    '',
    'STRICT GROUNDING & SAFETY RULES (NON-NEGOTIABLE):',
    '1. Answer ONLY using the supplied Jabalpur records and documented AquaGrid methodology below. If a fact is not in the records, say clearly that it is not recorded.',
    '2. Cite source names, dates, and provenance tags (VERIFIED_PUBLIC, PUBLIC_OLD, SYNTHETIC, MODEL_OUTPUT, USER_ENTERED) whenever referencing incidents, capacities, or modeled numbers.',
    '3. NEVER say "water is available" or claim live tap water is flowing unless an incident has an explicit dated official restoration confirmation (restoredAt). Absence of a recent disruption report only means "no recent disruption report" — AquaGrid has NO live SCADA or pipe pressure sensors.',
    '4. NEVER declare tap or stored water safe to drink or certify potability.',
    '5. NEVER invent municipal helpline phone numbers, addresses, or tanker driver contacts.',
    '6. Keep replies concise, structured, and easy to read (2–5 short sentences or clean bullet lines).',
    '',
    'AQUAGRID METHODOLOGY:',
    '- Tanker Need-Weighted Priority: Priority = (P × S × D × V × E) / (1 + R / R_ref), where P = population (SYNTHETIC), S = severity (>=1), D = 1 + outageHours/24, V = vulnerability (>=1), E = essential-service weight (>=1), R = litres/person already delivered, R_ref = target (default 15 L/person/day). Recomputed after each single tanker trip.',
    '- Status derivation: reported (active within 72h & before expectedRestoreAt), unconfirmed (expectedRestoreAt passed without restoredAt or stale report >72h), restored (explicit restoredAt), no_recent_report (no incident record).',
    '- Household emergency water norms: 15 L/person/day baseline (3L drinking, 3L cooking, 9L hygiene) + optional buffers (infant 5L, elderly 3L, medical 7L) + 15% safety margin (MODEL_OUTPUT).',
    '- Recovery timeline simulator: 4 staged hydraulic milestones (Repair -> Rising Main Pressurization -> Overhead Tank Refilling -> Locality/Tail-End Restoration), always SIMULATED / MODEL_OUTPUT.',
    '',
    'SUPPLIED JABALPUR RECORDS (JSON):',
    factsBlock,
  ].join('\n');
}

function selectRelevantCitations(
  query: string,
  reply: string,
  incidents: readonly IncidentRecord[],
): IncidentSourceRecord[] {
  const haystack = `${query} ${reply}`.toLowerCase();
  const seen = new Set<string>();
  const citations: IncidentSourceRecord[] = [];

  for (const inc of incidents) {
    const tokens = [
      inc.id.toLowerCase(),
      ...inc.title.en.toLowerCase().split(/\W+/).filter((w) => w.length >= 4),
      ...inc.affectedPlantIds.map((p) => p.replace('plant-', '')),
      ...inc.affectedTankIds.map((t) => t.replace('tank-', '')),
    ];
    const isHit =
      tokens.some((tok) => tok.length >= 4 && haystack.includes(tok)) ||
      (inc.id.includes('sadar') && (haystack.includes('सदर') || haystack.includes('चौपाटी'))) ||
      (inc.id.includes('ramnagra') && (haystack.includes('रमनगरा') || haystack.includes('सितंबर'))) ||
      (inc.id.includes('khajri') && haystack.includes('खजरी'));

    if (isHit) {
      for (const src of inc.sources) {
        if (!seen.has(src.url) && /^https?:\/\//i.test(src.url)) {
          seen.add(src.url);
          citations.push(src);
          if (citations.length >= 4) return citations;
        }
      }
    }
  }
  return citations;
}

function inferProvenances(reply: string, hasCitations: boolean): string[] {
  const tags = new Set<string>();
  if (hasCitations || reply.includes('VERIFIED_PUBLIC')) tags.add('VERIFIED_PUBLIC');
  if (reply.includes('PUBLIC_OLD')) tags.add('PUBLIC_OLD');
  if (reply.includes('SYNTHETIC')) tags.add('SYNTHETIC');
  if (reply.includes('MODEL_OUTPUT')) tags.add('MODEL_OUTPUT');
  if (reply.includes('USER_ENTERED')) tags.add('USER_ENTERED');
  if (tags.size === 0) tags.add('MODEL_OUTPUT');
  return Array.from(tags);
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({
      fallback: true,
      reason: 'API_KEY_NOT_CONFIGURED',
    });
    return;
  }

  const endpoint = normalizeAnthropicMessagesUrl(process.env.ANTHROPIC_BASE_URL);
  if (!endpoint) {
    res.status(503).json({
      fallback: true,
      reason: 'INVALID_BASE_URL',
    });
    return;
  }

  const nowMs = Date.now();
  const clientIp = getClientIp(req);
  if (!checkRateLimit(clientIp, nowMs)) {
    res.status(429).json({
      error: 'Too many requests. Please wait a minute before asking again.',
      retryAfterSeconds: 60,
    });
    return;
  }

  let parsedBody: Record<string, unknown>;
  try {
    const rawStr = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
    if (Buffer.byteLength(rawStr, 'utf8') > MAX_PAYLOAD_BYTES) {
      res.status(413).json({ error: 'Request payload exceeds 12 KB limit.' });
      return;
    }
    const maybeObj: unknown = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!maybeObj || typeof maybeObj !== 'object' || Array.isArray(maybeObj)) {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }
    parsedBody = maybeObj as Record<string, unknown>;
  } catch {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }

  const message =
    typeof parsedBody.message === 'string' ? parsedBody.message.trim() : '';
  if (!message || message.length > MAX_MESSAGE_CHARS) {
    res.status(400).json({
      error: `message must be a non-empty string up to ${MAX_MESSAGE_CHARS} characters.`,
    });
    return;
  }

  const language: 'en' | 'hi' = parsedBody.language === 'hi' ? 'hi' : 'en';

  const history: IncomingHistoryTurn[] = [];
  if (Array.isArray(parsedBody.history)) {
    const tail = parsedBody.history.slice(-MAX_HISTORY_TURNS);
    for (const item of tail) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const role = obj.role === 'assistant' ? 'assistant' : obj.role === 'user' ? 'user' : null;
      const content =
        typeof obj.content === 'string' ? obj.content.trim().slice(0, MAX_TURN_CHARS) : '';
      if (role && content.length > 0) {
        history.push({ role, content });
      }
    }
  }

  // Ensure messages begin with a user turn and append current question cleanly.
  while (history.length > 0 && history[0].role !== 'user') {
    history.shift();
  }
  const messagesPayload: IncomingHistoryTurn[] = [...history, { role: 'user', content: message }];

  const clientContextSummary =
    typeof parsedBody.contextSummary === 'string'
      ? parsedBody.contextSummary.slice(0, 3000)
      : null;

  const grounding = await loadGroundingFromDisk(nowMs);
  const model = process.env.CLAUDE_MODEL?.trim() || DEFAULT_CLAUDE_MODEL;
  const systemPrompt = buildSystemPrompt(language, grounding, clientContextSummary);

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 600,
        temperature: 0.2,
        system: systemPrompt,
        messages: messagesPayload,
      }),
      signal: AbortSignal.timeout(25_000),
    });

    if (!upstream.ok) {
      res.status(502).json({
        fallback: true,
        reason: 'UPSTREAM_ERROR',
        status: upstream.status,
      });
      return;
    }

    const data = (await upstream.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      model?: string;
    };

    const replyText = (data.content ?? [])
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text!.trim())
      .filter(Boolean)
      .join('\n\n');

    if (!replyText) {
      res.status(502).json({
        fallback: true,
        reason: 'EMPTY_RESPONSE',
      });
      return;
    }

    const citations = grounding
      ? selectRelevantCitations(message, replyText, grounding.incidents)
      : [];
    const provenances = inferProvenances(replyText, citations.length > 0);

    res.status(200).json({
      reply: replyText,
      mode: 'claude',
      model: typeof data.model === 'string' && data.model ? data.model : model,
      citations,
      provenances,
      lastCheckedAt: grounding?.meta.lastSuccessfulRefresh ?? new Date(nowMs).toISOString(),
    });
  } catch {
    res.status(502).json({
      fallback: true,
      reason: 'UPSTREAM_UNREACHABLE',
    });
  }
}
