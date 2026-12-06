import type { SavedCorridorItem } from '../types/tracking';
import { extractPlacesFromRawJson, type RawPlaceEntry } from './placeMatcher';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  'https://smartbusconnect-api.shameem278700.workers.dev'
)
  .trim()
  .replace(/\/+$/, '');

export const PLACES_CATALOG_STORAGE_KEY = 'smartbus_places_statewide_v1';
const LEGACY_STORAGE_KEYS = [
  'smartbus_places_v1',
  'smartbus_places_v2',
  'smartbus_places_v3',
  'smartbus_ap_places_v3',
  'smartbus_places_v4',
  'smartbus_places_v5',
  'smartbus_places_v6',
  'smartbus_places_v7',
  'smartbus_places_v8',
  'smartbus_places_final_v1',
  'smartbusconnect_feed_settings_v3',
  'smartbusconnect_hybrid_fallback_v1',
];
const PLACES_CATALOG_TTL_MS = 24 * 60 * 60 * 1000;

export const CANONICAL_PLACES: Record<
  string,
  { id: string; name: string; shortName: string; lat: number; lng: number }
> = {
  '4851': { id: '4851', name: 'Guntur NTR Bus Station', shortName: 'Guntur', lat: 16.29606, lng: 80.45629 },
  '14701': { id: '14701', name: 'Tenali', shortName: 'Tenali', lat: 16.24424, lng: 80.64388 },
  '8831': { id: '8831', name: 'Mangalagiri', shortName: 'Mangalagiri', lat: 16.43396, lng: 80.5657 },
  '15881': { id: '15881', name: 'Vijayawada PNBS', shortName: 'Vijayawada', lat: 16.50889, lng: 80.6166 },
  '11811': { id: '11811', name: 'Piduguralla', shortName: 'Piduguralla', lat: 16.48181, lng: 79.87772 },
  '10311': { id: '10311', name: 'Narasaraopet', shortName: 'Narasaraopet', lat: 16.23585, lng: 80.04145 },
  '10841': { id: '10841', name: 'Ongole', shortName: 'Ongole', lat: 15.5057, lng: 80.0499 },
  '10471': { id: '10471', name: 'Nellore', shortName: 'Nellore', lat: 14.4426, lng: 79.9865 },
  '3791': { id: '3791', name: 'Eluru', shortName: 'Eluru', lat: 16.7107, lng: 81.0952 },
  '12461': { id: '12461', name: 'Rajamahendravaram', shortName: 'Rajamahendravaram', lat: 17.0005, lng: 81.804 },
  '6161': { id: '6161', name: 'Kakinada', shortName: 'Kakinada', lat: 16.9891, lng: 82.2475 },
  '15941': { id: '15941', name: 'Visakhapatnam Dwaraka', shortName: 'Visakhapatnam', lat: 17.72393, lng: 83.30636 },
  '14101': { id: '14101', name: 'Srikakulam', shortName: 'Srikakulam', lat: 18.2949, lng: 83.8938 },
  '14911': { id: '14911', name: 'Tirupathi', shortName: 'Tirupathi', lat: 13.6288, lng: 79.4192 },
  '6021': { id: '6021', name: 'Kadapa', shortName: 'Kadapa', lat: 14.4673, lng: 78.8242 },
  '7921': { id: '7921', name: 'Kurnool', shortName: 'Kurnool', lat: 15.8281, lng: 78.0373 },
  '551': { id: '551', name: 'Anantapur', shortName: 'Anantapur', lat: 14.6819, lng: 77.6006 },
};

const STATION_OVERRIDES_KEY = 'smartbusconnect_station_overrides_v2';
const RECENT_ROUTES_KEY = 'smartbusconnect_recent_routes_v1';
const FAVORITE_ROUTES_KEY = 'smartbusconnect_favorite_routes_v1';
const OSRM_CACHE_PREFIX = 'smartbusconnect_osrm_v1_';
const OSRM_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function buildWorkerTrackingUrl(originId: string, destId: string): string {
  return `${API_BASE_URL}/api/v1/tracking/${encodeURIComponent(originId)}/${encodeURIComponent(destId)}`;
}

export function enforceCanonicalPlaces(entries: RawPlaceEntry[]): RawPlaceEntry[] {
  const seenCanonical = new Set<string>();
  const normalized = entries.map((entry) => {
    const canonical = CANONICAL_PLACES[entry.id];
    if (canonical) {
      seenCanonical.add(entry.id);
      return {
        id: canonical.id,
        name: canonical.name,
        lat: canonical.lat,
        lng: canonical.lng,
        isPrimaryHub: true,
      };
    }
    return {
      ...entry,
      isPrimaryHub: entry.isPrimaryHub ?? entry.id.length <= 6,
    };
  });

  for (const canonical of Object.values(CANONICAL_PLACES)) {
    if (!seenCanonical.has(canonical.id)) {
      normalized.unshift({
        id: canonical.id,
        name: canonical.name,
        lat: canonical.lat,
        lng: canonical.lng,
        isPrimaryHub: true,
      });
    }
  }

  return normalized;
}

function sanitizeStationOverrides(raw: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k.trim();
    const val = typeof v === 'string' ? v.trim() : '';
    if (CANONICAL_PLACES[key] || CANONICAL_PLACES[val]) continue;
    if (/^[A-Za-z0-9_-]{1,24}$/.test(val)) {
      clean[key] = val;
    }
  }
  return clean;
}

export function loadStationIdOverrides(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(STATION_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean = sanitizeStationOverrides(parsed as Record<string, string>);
    if (Object.keys(clean).length !== Object.keys(parsed).length) {
      window.localStorage.setItem(STATION_OVERRIDES_KEY, JSON.stringify(clean));
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveStationIdOverrides(overrides: Record<string, string>): void {
  try {
    const clean = sanitizeStationOverrides(overrides);
    window.localStorage.setItem(STATION_OVERRIDES_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage errors
  }
}

interface CompactCatalogCache {
  cachedAt: number;
  places: Array<[string, string, number | null, number | null, 0 | 1]>;
}

/**
 * Clears deprecated places & feed caches on startup.
 */
export function purgeLegacyPlacesCaches(): void {
  try {
    for (const oldKey of LEGACY_STORAGE_KEYS) {
      window.localStorage.removeItem(oldKey);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Reads the cached 11,156-stop APSRTC catalog from localStorage (`smartbus_places_statewide_v1`).
 */
export function loadCachedPlacesCatalog(): {
  places: RawPlaceEntry[];
  isFresh: boolean;
} {
  purgeLegacyPlacesCaches();
  try {
    const raw = window.localStorage.getItem(PLACES_CATALOG_STORAGE_KEY);
    if (!raw) return { places: [], isFresh: false };
    const parsed = JSON.parse(raw) as CompactCatalogCache | RawPlaceEntry[];
    if (Array.isArray(parsed)) {
      const places = enforceCanonicalPlaces(extractPlacesFromRawJson(parsed));
      return { places, isFresh: places.length > 0 };
    }
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.places)) {
      const places = enforceCanonicalPlaces(extractPlacesFromRawJson(parsed.places));
      const isFresh =
        places.length > 0 &&
        typeof parsed.cachedAt === 'number' &&
        Date.now() - parsed.cachedAt < PLACES_CATALOG_TTL_MS;
      return { places, isFresh };
    }
    return { places: [], isFresh: false };
  } catch {
    return { places: [], isFresh: false };
  }
}

export function savePlacesCatalogToStorage(entries: RawPlaceEntry[]): void {
  if (!entries.length) return;
  const canonicalEntries = enforceCanonicalPlaces(entries);
  const compact: CompactCatalogCache = {
    cachedAt: Date.now(),
    places: canonicalEntries.map((e) => [
      e.id,
      e.name,
      e.lat !== undefined ? Number(e.lat.toFixed(5)) : null,
      e.lng !== undefined ? Number(e.lng.toFixed(5)) : null,
      e.isPrimaryHub ? 1 : 0,
    ]),
  };

  try {
    purgeLegacyPlacesCaches();
    window.localStorage.setItem(PLACES_CATALOG_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    try {
      purgeLegacyPlacesCaches();
      Object.keys(window.localStorage)
        .filter((k) => k.startsWith(OSRM_CACHE_PREFIX))
        .forEach((k) => window.localStorage.removeItem(k));
      window.localStorage.setItem(PLACES_CATALOG_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota failure; in-memory catalog still works for the session
    }
  }
}

/**
 * Fetches all 11,156 official APSRTC stops once from `${API_BASE_URL}/api/v1/places`
 * and caches them in localStorage under `smartbus_places_statewide_v1`.
 */
export async function fetchAllPlacesCatalog(
  signal?: AbortSignal
): Promise<RawPlaceEntry[]> {
  const { places: cached, isFresh } = loadCachedPlacesCatalog();
  if (isFresh && cached.length >= 100) {
    return cached;
  }

  try {
    const res = await fetch(`${API_BASE_URL}/api/v1/places`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (res.ok) {
      const json = await res.json();
      const extracted = enforceCanonicalPlaces(extractPlacesFromRawJson(json));
      if (extracted.length > 0) {
        savePlacesCatalogToStorage(extracted);
        return extracted;
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
  }

  return cached;
}

/**
 * Queries `${API_BASE_URL}/api/v1/places?q=${query}` for targeted live lookups.
 */
export async function fetchRemotePlaces(
  query: string,
  signal?: AbortSignal
): Promise<RawPlaceEntry[]> {
  const cleanQ = query.trim();
  if (cleanQ.length < 2) return [];

  try {
    const url = `${API_BASE_URL}/api/v1/places?q=${encodeURIComponent(cleanQ)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) return [];
    const json = await res.json();
    return extractPlacesFromRawJson(json).map((entry) => {
      const canonical = CANONICAL_PLACES[entry.id];
      return canonical
        ? {
            id: canonical.id,
            name: canonical.name,
            lat: canonical.lat,
            lng: canonical.lng,
            isPrimaryHub: true,
          }
        : entry;
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return [];
  }
}

function sanitizeCorridorItem(item: SavedCorridorItem): SavedCorridorItem {
  const parts = item.label.split('→').map((s) => s.trim());
  const canonOrigin = CANONICAL_PLACES[item.originId];
  const canonDest = CANONICAL_PLACES[item.destId];
  if (parts.length === 2 && (canonOrigin || canonDest)) {
    const left = canonOrigin ? canonOrigin.shortName : parts[0];
    const right = canonDest ? canonDest.shortName : parts[1];
    return { ...item, label: `${left} → ${right}` };
  }
  return item;
}

export function loadSavedCorridors(kind: 'recent' | 'favorite'): SavedCorridorItem[] {
  const key = kind === 'recent' ? RECENT_ROUTES_KEY : FAVORITE_ROUTES_KEY;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedCorridorItem =>
          Boolean(
            item &&
              typeof item.originId === 'string' &&
              typeof item.destId === 'string' &&
              typeof item.label === 'string'
          )
      )
      .map(sanitizeCorridorItem);
  } catch {
    return [];
  }
}

export function pushRecentCorridor(item: SavedCorridorItem): SavedCorridorItem[] {
  const sanitized = sanitizeCorridorItem(item);
  const existing = loadSavedCorridors('recent').filter(
    (r) => !(r.originId === sanitized.originId && r.destId === sanitized.destId)
  );
  const next = [sanitized, ...existing].slice(0, 6);
  try {
    window.localStorage.setItem(RECENT_ROUTES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function toggleFavoriteCorridor(item: SavedCorridorItem): SavedCorridorItem[] {
  const sanitized = sanitizeCorridorItem(item);
  const existing = loadSavedCorridors('favorite');
  const exists = existing.some(
    (r) => r.originId === sanitized.originId && r.destId === sanitized.destId
  );
  const next = exists
    ? existing.filter(
        (r) => !(r.originId === sanitized.originId && r.destId === sanitized.destId)
      )
    : [sanitized, ...existing].slice(0, 10);
  try {
    window.localStorage.setItem(FAVORITE_ROUTES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export interface OsrmGeometryResult {
  polyline: [number, number][];
  distanceKm: number;
}

/**
 * Fetches actual driving highway road geometry from OSRM and caches per originId-destId in localStorage.
 */
export async function fetchOsrmCorridorGeometry(
  originId: string,
  destId: string,
  originCoords: [number, number],
  destCoords: [number, number],
  signal?: AbortSignal
): Promise<OsrmGeometryResult | null> {
  const cacheKey = `${OSRM_CACHE_PREFIX}${originId}_${destId}`;

  try {
    const cachedRaw = window.localStorage.getItem(cacheKey);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (
        cached &&
        Array.isArray(cached.polyline) &&
        cached.polyline.length >= 2 &&
        typeof cached.cachedAt === 'number' &&
        Date.now() - cached.cachedAt < OSRM_TTL_MS
      ) {
        return {
          polyline: cached.polyline,
          distanceKm: Number(cached.distanceKm || 0),
        };
      }
    }
  } catch {
    // Ignore malformed cache entry
  }

  const [lat1, lng1] = originCoords;
  const [lat2, lng2] = destCoords;
  const url = `https://router.project-osrm.org/route/v1/driving/${lng1},${lat1};${lng2},${lat2}?overview=full&geometries=geojson`;

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const json = await res.json();
    const firstRoute = json?.routes?.[0];
    const coords = firstRoute?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;

    const step = Math.max(1, Math.floor(coords.length / 260));
    const polyline: [number, number][] = [];
    for (let i = 0; i < coords.length; i += step) {
      const pt = coords[i];
      if (Array.isArray(pt) && pt.length >= 2) {
        polyline.push([Number(pt[1].toFixed(5)), Number(pt[0].toFixed(5))]);
      }
    }
    const lastPt = coords[coords.length - 1];
    if (Array.isArray(lastPt) && lastPt.length >= 2) {
      const lastLatLng: [number, number] = [
        Number(lastPt[1].toFixed(5)),
        Number(lastPt[0].toFixed(5)),
      ];
      const prev = polyline[polyline.length - 1];
      if (!prev || prev[0] !== lastLatLng[0] || prev[1] !== lastLatLng[1]) {
        polyline.push(lastLatLng);
      }
    }

    const distanceKm = Number(((Number(firstRoute.distance) || 0) / 1000).toFixed(1));
    const result: OsrmGeometryResult = { polyline, distanceKm };

    try {
      window.localStorage.setItem(
        cacheKey,
        JSON.stringify({ ...result, cachedAt: Date.now() })
      );
    } catch {
      try {
        const osrmKeys = Object.keys(window.localStorage).filter((k) =>
          k.startsWith(OSRM_CACHE_PREFIX)
        );
        osrmKeys.slice(0, Math.max(1, Math.floor(osrmKeys.length / 2))).forEach((k) => {
          window.localStorage.removeItem(k);
        });
        window.localStorage.setItem(
          cacheKey,
          JSON.stringify({ ...result, cachedAt: Date.now() })
        );
      } catch {
        // Ignore
      }
    }

    return result;
  } catch {
    return null;
  }
}
