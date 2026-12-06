import type { StationInfo } from '../types/tracking';

export interface ParsedPlaceEntry {
  id: string;
  name: string;
  lat?: number;
  lng?: number;
  isPrimaryHub?: boolean;
}

export type RawPlaceEntry = ParsedPlaceEntry;

export interface PlaceStationMatch {
  defaultStationId: string;
  stationName: string;
  shortName: string;
  currentId: string;
  matchedId: string;
  matchedPlaceName: string;
  matchedCoords?: [number, number];
  alreadySame: boolean;
}

export interface BulkPlaceMatchResult {
  totalParsedPlaces: number;
  matches: PlaceStationMatch[];
}

const VALID_ID = /^[A-Za-z0-9_-]{1,24}$/;

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[()[\],._/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function haversineKm([lat1, lng1]: [number, number], [lat2, lng2]: [number, number]): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function parseCoord(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

export function extractPlacesFromRawJson(raw: unknown): ParsedPlaceEntry[] {
  const results: ParsedPlaceEntry[] = [];
  const seen = new Set<string>();

  const pushEntry = (
    rawId: unknown,
    rawName: unknown,
    rawLat?: unknown,
    rawLng?: unknown,
    rawIsPrimaryHub?: unknown
  ) => {
    const id = String(rawId ?? '').trim();
    const name = String(rawName ?? '').trim();
    if (!id || !name || !VALID_ID.test(id)) return;
    if (seen.has(id)) return;
    seen.add(id);

    const lat = parseCoord(rawLat);
    const lng = parseCoord(rawLng);
    const isPrimaryHub =
      typeof rawIsPrimaryHub === 'boolean'
        ? rawIsPrimaryHub
        : rawIsPrimaryHub === 1 || rawIsPrimaryHub === '1' || rawIsPrimaryHub === 'true'
          ? true
          : rawIsPrimaryHub === 0 || rawIsPrimaryHub === '0' || rawIsPrimaryHub === 'false'
            ? false
            : id.length <= 6;

    const entry: ParsedPlaceEntry = { id, name, isPrimaryHub };
    if (
      lat !== undefined &&
      lng !== undefined &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180 &&
      !(lat === 0 && lng === 0)
    ) {
      entry.lat = lat;
      entry.lng = lng;
    }
    results.push(entry);
  };

  const scanArray = (arr: unknown[]) => {
    for (const item of arr) {
      if (Array.isArray(item) && item.length >= 2) {
        // Compact cached tuple format: [id, name, lat?, lng?, isPrimaryHubFlag?]
        pushEntry(item[0], item[1], item[2], item[3], item[4]);
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id =
        obj.id ??
        obj.placeId ??
        obj.place_id ??
        obj.PLACE_ID ??
        obj.stopId ??
        obj.stop_id ??
        obj.stationId ??
        obj.code ??
        obj.value;
      const name =
        obj.name ??
        obj.placeName ??
        obj.place_name ??
        obj.PLACE_NAME ??
        obj.stopName ??
        obj.stop_name ??
        obj.stationName ??
        obj.label ??
        obj.title ??
        obj.text;
      const lat = obj.lat ?? obj.latitude ?? obj.stop_lat;
      const lng = obj.lng ?? obj.lon ?? obj.longitude ?? obj.stop_lon;
      const isPrimaryHub = obj.isPrimaryHub ?? obj.is_primary_hub;
      pushEntry(id, name, lat, lng, isPrimaryHub);
    }
  };

  if (Array.isArray(raw)) {
    scanArray(raw);
    return results;
  }

  if (raw && typeof raw === 'object') {
    const root = raw as Record<string, unknown>;
    const listKeys = ['places', 'data', 'stops', 'stations', 'results', 'items', 'list'];
    for (const k of listKeys) {
      if (Array.isArray(root[k])) {
        scanArray(root[k] as unknown[]);
        if (results.length > 0) return results;
      }
    }

    // Dictionary fallback: { "4851": "GUNTUR" } or { "GUNTUR": "4851" }
    for (const [k, v] of Object.entries(root)) {
      if (typeof v === 'string' || typeof v === 'number') {
        const keyTrim = k.trim();
        const valTrim = String(v).trim();
        if (/^\d+$/.test(keyTrim) && valTrim.length >= 2) {
          pushEntry(keyTrim, valTrim);
        } else if (/^\d+$/.test(valTrim) && keyTrim.length >= 2) {
          pushEntry(valTrim, keyTrim);
        }
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        const obj = v as Record<string, unknown>;
        const id = obj.id ?? obj.placeId ?? obj.place_id ?? obj.stop_id ?? k;
        const name = obj.name ?? obj.placeName ?? obj.place_name ?? obj.stop_name ?? obj.label;
        pushEntry(id, name, obj.lat ?? obj.latitude, obj.lng ?? obj.longitude);
      }
    }
  }

  return results;
}

const MAJOR_HUB_SUFFIXES = [
  'bs',
  'bus stand',
  'bus station',
  'ntr',
  'ntr bus station',
  'pnbs',
  'dwaraka',
  'dwaraka bus station',
  'rtc',
  'rtc complex',
  'complex',
  'depot',
  'main',
  'city',
  'old bridge',
];

function scorePlaceForStation(place: ParsedPlaceEntry, station: StationInfo): number {
  const normPlace = normalizeText(place.name);
  if (!normPlace) return 0;

  // If place carries GPS coordinates, reject stops >45 km away from the town
  let distBonus = 0;
  if (place.lat !== undefined && place.lng !== undefined) {
    const distKm = haversineKm(station.coords, [place.lat, place.lng]);
    if (distKm > 45) return 0;
    distBonus = Math.max(0, 15 - distKm);
  }

  const candidateNames = new Set<string>([
    normalizeText(station.name),
    normalizeText(station.shortName),
    ...(station.aliases ?? []).map(normalizeText),
  ]);

  let nameScore = 0;

  for (const alias of candidateNames) {
    if (!alias) continue;

    if (normPlace === alias) {
      nameScore = Math.max(nameScore, 100);
      continue;
    }

    if (normPlace.startsWith(`${alias} `)) {
      const remainder = normPlace.slice(alias.length + 1).trim();
      if (MAJOR_HUB_SUFFIXES.some((s) => remainder === s || remainder.startsWith(`${s} `))) {
        nameScore = Math.max(nameScore, 92);
      } else {
        const penalty =
          remainder.includes('bypass') ||
          remainder.includes('cross') ||
          remainder.includes('toll') ||
          remainder.includes('college') ||
          remainder.includes('flyover') ||
          remainder.includes('airport')
            ? 24
            : Math.min(20, remainder.length);
        nameScore = Math.max(nameScore, 76 - penalty);
      }
      continue;
    }

    const words = normPlace.split(' ');
    if (words.includes(alias) && alias.length >= 4) {
      const penalty = Math.min(20, Math.abs(normPlace.length - alias.length));
      nameScore = Math.max(nameScore, 54 - penalty);
    }
  }

  if (nameScore === 0) return 0;

  // Strongly prioritize official primary hubs (`isPrimaryHub === true` & short <= 6 digit IDs)
  const idLen = place.id.length;
  const primaryHubBonus = place.isPrimaryHub ? 25 : 0;
  const shortIdBonus = idLen <= 5 ? 42 : idLen === 6 ? 34 : 0;

  return nameScore + primaryHubBonus + shortIdBonus + distBonus;
}

const CANONICAL_LOCKED_IDS = new Set([
  '4851',
  '14701',
  '8831',
  '15881',
  '11811',
  '10311',
  '10841',
  '10471',
  '3791',
  '12461',
  '6161',
  '15941',
  '14101',
  '14911',
  '6021',
  '7921',
  '551',
]);

export function matchPlacesJsonToStations(
  rawJson: unknown,
  stations: StationInfo[]
): BulkPlaceMatchResult {
  const places = extractPlacesFromRawJson(rawJson);
  const matches: PlaceStationMatch[] = [];

  for (const station of stations) {
    // Never overwrite canonical locked primary hubs
    if (CANONICAL_LOCKED_IDS.has(station.defaultId) || CANONICAL_LOCKED_IDS.has(station.id)) {
      continue;
    }

    let bestPlace: ParsedPlaceEntry | null = null;
    let bestScore = 0;

    for (const place of places) {
      if (CANONICAL_LOCKED_IDS.has(place.id)) continue;
      const score = scorePlaceForStation(place, station);
      if (
        score > bestScore ||
        (score === bestScore &&
          score > 0 &&
          bestPlace &&
          (place.id.length < bestPlace.id.length || place.name.length < bestPlace.name.length))
      ) {
        bestScore = score;
        bestPlace = place;
      }
    }

    if (bestPlace && bestScore >= 50) {
      matches.push({
        defaultStationId: station.defaultId,
        stationName: station.name,
        shortName: station.shortName,
        currentId: station.id,
        matchedId: bestPlace.id,
        matchedPlaceName: bestPlace.name,
        matchedCoords:
          bestPlace.lat !== undefined && bestPlace.lng !== undefined
            ? [bestPlace.lat, bestPlace.lng]
            : undefined,
        alreadySame: station.id === bestPlace.id,
      });
    }
  }

  return {
    totalParsedPlaces: places.length,
    matches,
  };
}
