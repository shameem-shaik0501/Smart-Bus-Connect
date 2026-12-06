import express from 'express';
import axios from 'axios';
import NodeCache from 'node-cache';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_DEST_ID,
  DEFAULT_ORIGIN_ID,
  QUICK_CORRIDORS,
  STATIONS,
  resolveCorridor,
} from './corridors.js';
import { normalizeBusJson } from '../utils/normalizeBusJson.js';

const STATEWIDE_GTFS_RT_URL = 'https://maps.reclaim.city/apsrtc/rt/vehicle_positions.json';
const ID_PATTERN = /^[A-Za-z0-9_-]{1,24}$/;
const BUS_PATTERN = /^[A-Za-z0-9-]{1,20}$/;

// 12-second TTL cache for statewide feed and custom proxy calls
const trackingCache = new NodeCache({
  stdTTL: 12,
  checkperiod: 15,
  maxKeys: 500,
  useClones: false,
});

function isValidStopId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value.trim());
}

function sanitizeBusQuery(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toUpperCase();
  return BUS_PATTERN.test(trimmed) ? trimmed : null;
}

function isPrivateIpAddress(ip) {
  const clean = ip.toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(clean);

  if (version === 4) {
    const [a, b] = clean.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }

  if (version === 6) {
    if (
      clean === '::1' ||
      clean === '::' ||
      clean.startsWith('fe80:') ||
      clean.startsWith('fc') ||
      clean.startsWith('fd')
    ) {
      return true;
    }
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice(7);
      return net.isIP(mapped) === 4 ? isPrivateIpAddress(mapped) : true;
    }
  }

  return false;
}

function isPrivateOrBlockedHostname(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }
  if (net.isIP(host)) {
    return isPrivateIpAddress(host);
  }
  return false;
}

async function buildSafeUpstreamUrl(template, originId, destId) {
  const safeOrigin = encodeURIComponent(originId);
  const safeDest = encodeURIComponent(destId);

  let rawUrl;
  if (template.includes('{originId}') || template.includes('{destId}')) {
    rawUrl = template
      .replace(/\{originId\}/g, safeOrigin)
      .replace(/\{destId\}/g, safeDest);
  } else {
    const separator = template.includes('?') ? '&' : '?';
    rawUrl = `${template}${separator}from=${safeOrigin}&to=${safeDest}`;
  }

  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Upstream URL must use http or https protocol.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Upstream URL must not embed credentials.');
  }
  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    throw new Error('Private, loopback, or internal upstream hosts are not allowed.');
  }

  if (!net.isIP(parsed.hostname)) {
    const records = await dns.lookup(parsed.hostname, { all: true });
    if (!records.length || records.some((r) => isPrivateIpAddress(r.address))) {
      throw new Error('Upstream hostname resolved to a restricted network address.');
    }
  }

  return parsed.toString();
}

function buildPostPayload(bodyTemplate, originId, destId) {
  if (!bodyTemplate || !bodyTemplate.trim()) {
    return { originId, destId };
  }
  const replaced = bodyTemplate
    .replace(/\{originId\}/g, originId)
    .replace(/\{destId\}/g, destId);
  return JSON.parse(replaced);
}

async function fetchStatewideGtfsRaw() {
  const cacheKey = '__statewide_apsrtc_gtfs_rt__';
  const cached = trackingCache.get(cacheKey);
  if (cached) {
    return { data: cached, cacheStatus: 'HIT' };
  }

  const res = await axios.get(STATEWIDE_GTFS_RT_URL, {
    timeout: 8000,
    maxRedirects: 2,
    maxContentLength: 10 * 1024 * 1024,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      Accept: 'application/json',
    },
  });

  trackingCache.set(cacheKey, res.data, 12);
  return { data: res.data, cacheStatus: 'MISS' };
}

function createEmptyCorridorResponse(originId, destId, status, message, source = 'statewide') {
  const corridor = resolveCorridor(originId, destId);
  return {
    status,
    source,
    message,
    route: {
      originId: corridor.originId,
      originName: corridor.originName,
      destId: corridor.destId,
      destName: corridor.destName,
      distanceKm: corridor.distanceKm,
      polyline: corridor.polyline,
      stops: corridor.stops,
    },
    lastUpdated: new Date().toISOString(),
    totalScheduledServices: 0,
    buses: [],
    meta: {
      parsedCount: 0,
      skippedInvalidCount: 0,
      totalScheduledServices: 0,
      statewideTotalVehicles: 0,
    },
  };
}

export function createTrackingApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  // Pin-to-Pin Server-Side Redirect Rules (302)
  const handleLegacyRedirect = (req, res) => {
    const fromParam = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const toParam = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    const busParam = sanitizeBusQuery(req.query.bus);

    const originId = isValidStopId(fromParam) ? fromParam : DEFAULT_ORIGIN_ID;
    const destId = isValidStopId(toParam) ? toParam : DEFAULT_DEST_ID;
    const suffix = busParam ? `?bus=${encodeURIComponent(busParam)}` : '';

    return res.redirect(
      302,
      `/tracking/${encodeURIComponent(originId)}/${encodeURIComponent(destId)}${suffix}`
    );
  };

  app.get('/track', handleLegacyRedirect);
  app.get('/track/', handleLegacyRedirect);
  app.get('/tracking', handleLegacyRedirect);
  app.get('/tracking/', handleLegacyRedirect);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      cacheTtlSeconds: 12,
      defaultFeed: 'statewide-apsrtc-gtfs-rt',
    });
  });

  app.get('/api/v1/corridors', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      defaultCorridor: {
        originId: DEFAULT_ORIGIN_ID,
        destId: DEFAULT_DEST_ID,
      },
      stations: STATIONS,
      featuredCorridors: QUICK_CORRIDORS,
    });
  });

  // Cached Statewide APSRTC GTFS-RT mirror (12s TTL fallback if direct browser fetch is blocked)
  app.get('/api/v1/statewide', async (_req, res) => {
    try {
      const { data, cacheStatus } = await fetchStatewideGtfsRaw();
      res.setHeader('X-Cache', cacheStatus);
      res.setHeader('Cache-Control', 'public, max-age=12');
      return res.json(data);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Unable to reach statewide live feed.';
      return res.status(502).json({ error: detail });
    }
  });

  // Mode 3: Normalize Raw Imported /bulk/ or Flat JSON Snapshot
  app.post('/api/v1/tracking/:originId/:destId/normalize', (req, res) => {
    const originId = String(req.params.originId || '').trim();
    const destId = String(req.params.destId || '').trim();

    if (!isValidStopId(originId) || !isValidStopId(destId)) {
      return res.status(400).json({
        error: 'Invalid originId or destId. Use alphanumeric stop identifiers only.',
      });
    }

    const rawPayload = req.body?.payload;
    if (rawPayload === undefined || rawPayload === null) {
      return res.status(400).json({
        error: 'Missing JSON payload in request body.',
      });
    }

    let parsedPayload = rawPayload;
    if (typeof rawPayload === 'string') {
      try {
        parsedPayload = JSON.parse(rawPayload);
      } catch {
        return res.status(400).json({
          error: 'Invalid JSON syntax. Paste a complete JSON object or array.',
        });
      }
    }

    const normalized = normalizeBusJson(parsedPayload, originId, destId, {
      corridorBufferKm: 0,
    });
    const hasBuses = normalized.buses.length > 0;

    return res.json({
      status: hasBuses ? 'imported' : 'empty',
      source: 'imported',
      message: hasBuses
        ? `Parsed ${normalized.buses.length} live of ${normalized.totalScheduledServices} scheduled from imported snapshot.`
        : '0 live buses reporting in imported snapshot.',
      ...normalized,
    });
  });

  // Live APSRTC Place ID Lookup Proxy (queries myapsrtc.in / apsrtclivetrack.com or custom proxy origin)
  app.get('/api/v1/places/search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const proxyOriginHint =
      typeof req.query.proxyUrl === 'string' ? req.query.proxyUrl.trim() : '';

    if (query.length < 2 || query.length > 64) {
      return res.status(400).json({
        error: 'Enter at least 2 characters to search APSRTC Place IDs.',
      });
    }

    const cacheKey = `places_search_${query.toLowerCase()}_${proxyOriginHint}`;
    const cached = trackingCache.get(cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const encodedQ = encodeURIComponent(query);
    const candidateUrls = [];

    // If user configured a Custom Proxy URL, also try standard /places paths on its origin
    if (proxyOriginHint) {
      try {
        const parsedHint = new URL(
          proxyOriginHint.replace(/\{originId\}/g, '14701').replace(/\{destId\}/g, '4851')
        );
        if (
          (parsedHint.protocol === 'https:' || parsedHint.protocol === 'http:') &&
          !isPrivateOrBlockedHostname(parsedHint.hostname)
        ) {
          candidateUrls.push(
            `${parsedHint.origin}/api/places?q=${encodedQ}`,
            `${parsedHint.origin}/places/search?q=${encodedQ}`,
            `${parsedHint.origin}/places?q=${encodedQ}`
          );
        }
      } catch {
        // Ignore malformed proxy hint
      }
    }

    // Standard APSRTC / myapsrtc place search endpoints
    candidateUrls.push(
      `https://apsrtclivetrack.com/api/places/search?q=${encodedQ}`,
      `https://apsrtclivetrack.com/api/places?q=${encodedQ}`,
      `https://myapsrtc.in/api/places?q=${encodedQ}`,
      `https://myapsrtc.in/api/search/places?q=${encodedQ}`
    );

    const extracted = [];
    const seenIds = new Set();

    const extractPlacesList = (raw) => {
      if (Array.isArray(raw)) return raw;
      if (!raw || typeof raw !== 'object') return [];
      for (const key of ['places', 'data', 'results', 'items', 'stops', 'list', 'stations']) {
        if (Array.isArray(raw[key])) return raw[key];
      }
      return [];
    };

    for (const url of candidateUrls) {
      try {
        const parsed = new URL(url);
        if (!net.isIP(parsed.hostname)) {
          const records = await dns.lookup(parsed.hostname, { all: true });
          if (!records.length || records.some((r) => isPrivateIpAddress(r.address))) {
            continue;
          }
        }

        const upstream = await axios.get(url, {
          timeout: 3500,
          maxRedirects: 0,
          maxContentLength: 1024 * 1024,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
            Accept: 'application/json, text/plain, */*',
          },
        });

        let data = upstream.data;
        if (typeof data === 'string') {
          if (data.trim().startsWith('<')) continue;
          data = JSON.parse(data);
        }

        const list = extractPlacesList(data);
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const id = String(
            item.id ?? item.placeId ?? item.place_id ?? item.stopId ?? item.code ?? ''
          ).trim();
          const name = String(
            item.name ?? item.placeName ?? item.place_name ?? item.label ?? item.value ?? ''
          ).trim();
          if (id && name && ID_PATTERN.test(id) && !seenIds.has(id)) {
            seenIds.add(id);
            extracted.push({ id, name, source: parsed.hostname });
          }
        }

        if (extracted.length > 0) break;
      } catch {
        // Try next candidate endpoint
      }
    }

    const payload = {
      query,
      results: extracted.slice(0, 25),
      message:
        extracted.length > 0
          ? `Found ${extracted.length} APSRTC place match${extracted.length === 1 ? '' : 'es'}.`
          : 'Live place search returned no public JSON matches. Paste the places JSON list from Chrome DevTools below to auto-populate all 50 towns at once.',
    };

    trackingCache.set(cacheKey, payload, 900);
    return res.json(payload);
  });

  // Mode 1 (default) or Mode 2 (custom proxy URL) Cached Tracking Endpoint
  const handleTrackingRequest = async (req, res) => {
    const originId = String(req.params.originId || '').trim();
    const destId = String(req.params.destId || '').trim();

    if (!isValidStopId(originId) || !isValidStopId(destId)) {
      return res.status(400).json({
        error: 'Invalid originId or destId. Use alphanumeric stop identifiers only.',
      });
    }

    if (originId === destId) {
      return res.status(400).json({
        error: 'Origin and destination stops must be different.',
      });
    }

    const customUrl =
      typeof req.body?.upstreamUrl === 'string' ? req.body.upstreamUrl.trim() : '';
    const customMethod =
      typeof req.body?.upstreamMethod === 'string' &&
      req.body.upstreamMethod.trim().toUpperCase() === 'POST'
        ? 'POST'
        : 'GET';
    const customBodyTemplate =
      typeof req.body?.upstreamBodyTemplate === 'string'
        ? req.body.upstreamBodyTemplate.trim()
        : '';

    // Mode 1 fallback on direct API GET: Open Statewide APSRTC GTFS-RT filtered to corridor
    if (!customUrl) {
      try {
        const { data, cacheStatus } = await fetchStatewideGtfsRaw();
        const normalized = normalizeBusJson(data, originId, destId);
        const hasBuses = normalized.buses.length > 0;

        res.setHeader('X-Cache', cacheStatus);
        res.setHeader('Cache-Control', 'public, max-age=12');
        return res.json({
          status: hasBuses ? 'live' : 'empty',
          source: 'statewide',
          message: hasBuses
            ? `${normalized.buses.length} live APSRTC buses along this corridor.`
            : '0 live buses reporting on this corridor.',
          ...normalized,
        });
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'Unable to fetch statewide live feed.';
        return res.status(502).json(
          createEmptyCorridorResponse(originId, destId, 'error', detail, 'statewide')
        );
      }
    }

    // Mode 2: Custom Proxy / Bulk Endpoint
    let targetUrl;
    try {
      targetUrl = await buildSafeUpstreamUrl(customUrl, originId, destId);
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid upstream URL.',
      });
    }

    let postData;
    if (customMethod === 'POST') {
      try {
        postData = buildPostPayload(customBodyTemplate, originId, destId);
      } catch {
        return res.status(400).json({
          error: 'Invalid JSON in POST body template.',
        });
      }
    }

    const cacheKey = `${originId}-${destId}-${customMethod}-${targetUrl}-${customBodyTemplate}`;
    const cached = trackingCache.get(cacheKey);
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      res.setHeader('Cache-Control', 'public, max-age=12');
      return res.json(cached);
    }

    try {
      const upstreamRes = await axios({
        method: customMethod,
        url: targetUrl,
        timeout: 8000,
        maxRedirects: 0,
        maxContentLength: 5 * 1024 * 1024,
        maxBodyLength: 5 * 1024 * 1024,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          Accept: 'application/json, text/plain, */*',
          'Accept-Language': 'en-US,en;q=0.9',
          ...(customMethod === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(customMethod === 'POST' ? { data: postData } : {}),
      });

      let rawData = upstreamRes.data;
      if (typeof rawData === 'string') {
        try {
          rawData = JSON.parse(rawData);
        } catch {
          throw new Error('Upstream endpoint did not return valid JSON.');
        }
      }

      // Mode 2 (Custom Proxy): NEVER filter returned buses by a 15 km bounding-box radius
      const normalized = normalizeBusJson(rawData, originId, destId, {
        corridorBufferKm: 0,
      });
      const hasBuses = normalized.buses.length > 0;

      const responsePayload = {
        status: hasBuses ? 'live' : 'empty',
        source: 'proxy',
        message: hasBuses
          ? `${normalized.buses.length} live${normalized.totalScheduledServices > 0 ? ` / ${normalized.totalScheduledServices} scheduled` : ''} from custom endpoint.`
          : `0 live buses reporting for ${normalized.route.originName} (${originId}) → ${normalized.route.destName} (${destId}). If this route uses a different APSRTC station ID, click 'Place ID' above to update it.`,
        ...normalized,
      };

      trackingCache.set(cacheKey, responsePayload);
      res.setHeader('X-Cache', 'MISS');
      res.setHeader('Cache-Control', 'public, max-age=12');
      return res.json(responsePayload);
    } catch (err) {
      const detail = axios.isAxiosError(err)
        ? err.response
          ? `Upstream returned HTTP ${err.response.status}.`
          : err.code === 'ECONNABORTED'
            ? 'Upstream request timed out after 8 seconds.'
            : err.message
        : err instanceof Error
          ? err.message
          : 'Upstream request failed.';

      return res.status(502).json(
        createEmptyCorridorResponse(originId, destId, 'error', `Live fetch failed: ${detail}`, 'proxy')
      );
    }
  };

  app.get('/api/v1/tracking/:originId/:destId', handleTrackingRequest);
  app.post('/api/v1/tracking/:originId/:destId', handleTrackingRequest);

  return app;
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  const PORT = Number(process.env.PORT || 3000);
  const app = createTrackingApp();
  const distPath = path.resolve(path.dirname(currentFile), '../dist');

  app.use(express.static(distPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartBus Connect server listening on http://0.0.0.0:${PORT}`);
  });
}
