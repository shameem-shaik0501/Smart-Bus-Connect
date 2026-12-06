import {
  haversineKm,
  isPointOnCorridorOrApproaching,
  pointToPolylineDistanceKm,
  resolveCorridor,
} from '../server/corridors.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function buildCaseInsensitiveMap(obj) {
  const map = new Map();
  if (!isPlainObject(obj)) return map;

  for (const [key, value] of Object.entries(obj)) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!map.has(normalizedKey)) {
      map.set(normalizedKey, value);
    }
  }
  return map;
}

function pickField(map, candidates) {
  for (const candidate of candidates) {
    const norm = candidate.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (map.has(norm)) {
      const value = map.get(norm);
      if (value !== undefined && value !== null && value !== '') {
        return value;
      }
    }
  }
  return undefined;
}

function parseFiniteNumber(val) {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/[^\d.+-]/g, '');
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseEpochMs(val) {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return val > 1e12 ? Math.round(val) : Math.round(val * 1000);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{10,13}$/.test(trimmed)) {
      const num = Number(trimmed);
      return num > 1e12 ? num : num * 1000;
    }
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function normalizeBearing(val) {
  const n = parseFiniteNumber(val);
  if (n === null) return 0;
  return Math.round(((n % 360) + 360) % 360);
}

export function deriveCrowdLevel(onBoard, totalSeats, isOnline = true) {
  if (onBoard === null || onBoard === undefined) {
    return 'OFFLINE';
  }
  const safeTotal = Math.max(1, totalSeats);
  const available = Math.max(0, safeTotal - onBoard);
  const pct = Math.round((onBoard / safeTotal) * 100);
  if (available === 0 || pct >= 98) return 'FULL';
  if (pct > 85) return 'HIGH';
  if (pct >= 60) return 'MODERATE';
  return 'LOW';
}

function looksLikeBusRecord(item) {
  if (!isPlainObject(item)) return false;
  const map = buildCaseInsensitiveMap(item);
  const hasCoords =
    pickField(map, ['lat', 'latitude', 'gpslat', 'currlat', 'buslat', 'y']) !== undefined &&
    pickField(map, ['lng', 'lon', 'long', 'longitude', 'gpslng', 'gpslon', 'currlng', 'buslng', 'x']) !== undefined;
  const hasVehicle =
    pickField(map, ['vehiclenumber', 'vehicleno', 'vehno', 'busno', 'regno', 'registrationnumber', 'oprsno', 'serviceno']) !== undefined;
  return hasCoords || hasVehicle;
}

function extractFlatBusArray(rawPayload) {
  if (Array.isArray(rawPayload)) {
    return rawPayload;
  }
  if (!isPlainObject(rawPayload)) {
    return [];
  }

  const rootMap = buildCaseInsensitiveMap(rawPayload);
  const priorityArrayKeys = [
    'buses',
    'vehicles',
    'buslist',
    'vehiclelist',
    'trips',
    'services',
    'livedata',
    'livetrack',
    'tracklist',
    'records',
    'items',
    'results',
    'result',
    'list',
    'data',
  ];

  for (const key of priorityArrayKeys) {
    const val = pickField(rootMap, [key]);
    if (Array.isArray(val)) {
      return val;
    }
    if (isPlainObject(val)) {
      const nested = extractFlatBusArray(val);
      if (nested.length > 0) return nested;
    }
  }

  for (const value of Object.values(rawPayload)) {
    if (Array.isArray(value) && value.length > 0 && looksLikeBusRecord(value[0])) {
      return value;
    }
  }

  if (looksLikeBusRecord(rawPayload)) {
    return [rawPayload];
  }

  return [];
}

function normalizePolyline(rawPolyline) {
  if (!Array.isArray(rawPolyline) || rawPolyline.length < 2) return null;
  const coords = rawPolyline
    .map((pt) => {
      if (Array.isArray(pt) && pt.length >= 2) {
        const lat = parseFiniteNumber(pt[0]);
        const lng = parseFiniteNumber(pt[1]);
        if (lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
          return [Number(lat.toFixed(5)), Number(lng.toFixed(5))];
        }
      } else if (isPlainObject(pt)) {
        const ptMap = buildCaseInsensitiveMap(pt);
        const lat = parseFiniteNumber(pickField(ptMap, ['lat', 'latitude']));
        const lng = parseFiniteNumber(pickField(ptMap, ['lng', 'lon', 'longitude']));
        if (lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
          return [Number(lat.toFixed(5)), Number(lng.toFixed(5))];
        }
      }
      return null;
    })
    .filter(Boolean);

  return coords.length >= 2 ? coords : null;
}

function buildScheduleWindow(startTime, endTime) {
  const start = typeof startTime === 'string' ? startTime.trim() : '';
  const end = typeof endTime === 'string' ? endTime.trim() : '';
  if (start && end) return `${start} - ${end}`;
  if (start) return start;
  if (end) return end;
  return null;
}

/**
 * Strictly deduplicates buses by normalized registration plate (`vehicleNo`),
 * keeping the record with the newest `lastSyncTimestamp` (or richest ePOS telemetry on tie).
 */
export function deduplicateBuses(buses) {
  const byKey = new Map();

  for (const bus of buses) {
    const dedupeKey = (bus.vehicleNo || bus.serviceDocId || '').trim().toUpperCase();
    if (!dedupeKey) continue;

    const existing = byKey.get(dedupeKey);
    if (!existing) {
      byKey.set(dedupeKey, bus);
      continue;
    }

    const existingTs = existing.lastSyncTimestamp ?? 0;
    const incomingTs = bus.lastSyncTimestamp ?? 0;
    if (incomingTs > existingTs) {
      byKey.set(dedupeKey, bus);
    } else if (incomingTs === existingTs && bus.isOnline && !existing.isOnline) {
      byKey.set(dedupeKey, bus);
    }
  }

  return Array.from(byKey.values());
}

function humanizeRouteId(routeId) {
  if (typeof routeId !== 'string' || !routeId.trim()) return null;
  const parts = routeId.split('-').filter(Boolean);
  if (parts.length <= 1) return routeId.toUpperCase();
  return parts
    .slice(1)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

function inferServiceTypeFromGtfs(routeId, tripId) {
  const combined = `${routeId || ''} ${tripId || ''}`.toLowerCase();
  if (combined.includes('super') || combined.includes('sl')) return 'Super Luxury';
  if (combined.includes('ultra') || combined.includes('ud')) return 'Ultra Deluxe';
  if (combined.includes('indra') || combined.includes('garuda') || combined.includes('amaravathi')) return 'AC Express';
  if (combined.includes('metro')) return 'Metro Express';
  if (combined.includes('exp')) return 'Express';
  if (combined.includes('pv') || combined.includes('palle')) return 'Pallevelugu';
  return 'APSRTC Live';
}

function normalizeGtfsEntity(entity, options) {
  const { corridor, corridorPolyline, corridorBufferKm, originCoords, destCoords, nowMs } = options;
  if (!isPlainObject(entity) || !isPlainObject(entity.vehicle)) return null;

  const v = entity.vehicle;
  const pos = isPlainObject(v.position) ? v.position : null;
  if (!pos) return null;

  const lat = parseFiniteNumber(pos.latitude);
  const lng = parseFiniteNumber(pos.longitude);
  if (
    lat === null ||
    lng === null ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180 ||
    (lat === 0 && lng === 0)
  ) {
    return null;
  }

  // Geographic corridor filter: keep only buses within bufferKm (default 15 km) of the active highway corridor
  if (corridorPolyline && corridorPolyline.length >= 2 && corridorBufferKm > 0) {
    const distFromCorridor = pointToPolylineDistanceKm([lat, lng], corridorPolyline);
    if (distFromCorridor > corridorBufferKm) {
      return null;
    }
  }

  const vehDesc = isPlainObject(v.vehicle) ? v.vehicle : {};
  const trip = isPlainObject(v.trip) ? v.trip : {};

  const vehicleNoRaw = vehDesc.licensePlate || vehDesc.label || vehDesc.id || entity.id;
  if (!vehicleNoRaw) return null;
  const vehicleNo = String(vehicleNoRaw).trim().toUpperCase().slice(0, 28);

  const serviceDocId = String(entity.id || vehDesc.id || vehicleNo).trim().slice(0, 64);
  const tripId = typeof trip.tripId === 'string' ? trip.tripId.trim() : null;
  const routeId = typeof trip.routeId === 'string' ? trip.routeId.trim() : null;

  // GTFS-RT position.speed is in m/s — convert to km/h
  const speedMs = parseFiniteNumber(pos.speed);
  const speedKmph = speedMs !== null ? Math.max(0, Math.min(130, Math.round(speedMs * 3.6))) : 0;
  const bearing = normalizeBearing(pos.bearing);

  const lastSyncTimestamp = parseEpochMs(v.timestamp);
  const lastUpdatedIso = lastSyncTimestamp ? new Date(lastSyncTimestamp).toISOString() : null;
  const lastTicketSyncSecAgo =
    lastSyncTimestamp !== null ? Math.max(0, Math.round((nowMs - lastSyncTimestamp) / 1000)) : null;

  const computedDistRem = destCoords
    ? Number((haversineKm([lat, lng], destCoords) * 1.15).toFixed(1))
    : null;
  const etaMinutes =
    computedDistRem !== null
      ? Math.max(1, Math.round((computedDistRem / Math.max(20, speedKmph || 38)) * 60))
      : null;

  let progressPct = 0;
  if (originCoords && destCoords) {
    const dFromOrigin = haversineKm(originCoords, [lat, lng]);
    const dToDest = haversineKm([lat, lng], destCoords);
    const total = dFromOrigin + dToDest;
    progressPct =
      total > 0 ? Math.max(0, Math.min(100, Math.round((dFromOrigin / total) * 100))) : 0;
  }

  const oprsFromTrip = tripId ? tripId.split('_').slice(0, 2).join('/') : null;
  const readableRoute = humanizeRouteId(routeId);

  return {
    serviceDocId,
    vehicleNo,
    oprsNo: oprsFromTrip ? oprsFromTrip.slice(0, 32) : null,
    serviceType: inferServiceTypeFromGtfs(routeId, tripId),
    depotName: readableRoute ? readableRoute.slice(0, 64) : null,
    sourceName: corridor.originName,
    destinationName: corridor.destName,
    scheduleWindow: null,
    lat: Number(lat.toFixed(5)),
    lng: Number(lng.toFixed(5)),
    bearing,
    headingDeg: bearing,
    speedKmph,
    isOnline: false,
    onBoard: null,
    availableSeats: null,
    totalBoarded: null,
    totalSeats: 55,
    crowdLevel: 'OFFLINE',
    lastSyncTimestamp,
    lastTicketSyncSecAgo,
    lastUpdated: lastUpdatedIso,
    etaMinutes,
    distanceRemainingKm: computedDistRem,
    nextStop: corridor.destName,
    progressPct,
  };
}

function normalizeSingleBusRecord(rawItem, options) {
  const {
    serviceDocId = null,
    entryLastUpdated = null,
    index = 0,
    corridor,
    originCoords,
    destCoords,
    nowMs,
  } = options;

  if (!isPlainObject(rawItem)) return null;

  const map = buildCaseInsensitiveMap(rawItem);
  const nestedLocation = pickField(map, ['location', 'gps', 'position', 'coords', 'coordinates']);
  const locMap = buildCaseInsensitiveMap(nestedLocation);
  const nestedSeats = pickField(map, ['seats', 'occupancy', 'ticketing', 'epos', 'etm']);
  const seatMap = buildCaseInsensitiveMap(nestedSeats);

  const lat = parseFiniteNumber(
    rawItem.latitude ??
      pickField(map, ['latitude', 'lat', 'gpslat', 'currlat', 'buslat', 'y']) ??
      pickField(locMap, ['latitude', 'lat', 'y'])
  );
  const lng = parseFiniteNumber(
    rawItem.longitude ??
      pickField(map, ['longitude', 'lng', 'lon', 'long', 'gpslng', 'gpslon', 'currlng', 'buslng', 'x']) ??
      pickField(locMap, ['longitude', 'lng', 'lon', 'long', 'x'])
  );

  if (
    lat === null ||
    lng === null ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180 ||
    (lat === 0 && lng === 0)
  ) {
    return null;
  }

  const oprsNoRaw = rawItem.oprsNo ?? pickField(map, ['oprsno', 'servicecode', 'tripcode']);
  const oprsNo = oprsNoRaw ? String(oprsNoRaw).trim().slice(0, 32) : null;

  const vehicleNoRaw =
    rawItem.vehicleNumber ??
    pickField(map, [
      'vehiclenumber',
      'vehicleno',
      'vehno',
      'busno',
      'regno',
      'registrationnumber',
      'registrationno',
      'busnumber',
      'serviceno',
      'vehicleid',
      'id',
    ]) ??
    oprsNo;
  const vehicleNo = String(vehicleNoRaw ?? `BUS-${index + 1}`)
    .trim()
    .toUpperCase()
    .slice(0, 28);

  const serviceTypeRaw =
    rawItem.serviceType ??
    pickField(map, [
      'servicetype',
      'servicename',
      'servicecategory',
      'bustype',
      'category',
      'service',
      'class',
    ]);
  const serviceType = String(serviceTypeRaw ?? 'Transit Service')
    .trim()
    .slice(0, 56);

  const depotNameRaw = rawItem.depotName ?? pickField(map, ['depotname', 'depot']);
  const depotName = depotNameRaw ? String(depotNameRaw).trim().slice(0, 64) : null;

  const sourceNameRaw = rawItem.sourceName ?? pickField(map, ['sourcename', 'originname', 'fromname']);
  const sourceName = sourceNameRaw
    ? String(sourceNameRaw).trim().slice(0, 64)
    : corridor.originName;

  const destinationNameRaw =
    rawItem.destinationName ?? pickField(map, ['destinationname', 'destname', 'toname']);
  const destinationName = destinationNameRaw
    ? String(destinationNameRaw).trim().slice(0, 64)
    : corridor.destName;

  const rawScheduleWindow = rawItem.scheduleWindow ?? pickField(map, ['schedulewindow']);
  const scheduleWindow =
    typeof rawScheduleWindow === 'string' && rawScheduleWindow.trim()
      ? rawScheduleWindow.trim().slice(0, 40)
      : buildScheduleWindow(
          rawItem.serviceStartTime ?? pickField(map, ['servicestarttime', 'starttime', 'departuretime']),
          rawItem.serviceEndTime ?? pickField(map, ['serviceendtime', 'endtime', 'arrivaltime'])
        );

  const bearing = normalizeBearing(
    rawItem.locationBearing ??
      rawItem.bearing ??
      pickField(map, ['locationbearing', 'bearing', 'headingdeg', 'heading', 'direction', 'course']) ??
      pickField(locMap, ['bearing', 'heading'])
  );

  const speedVal = parseFiniteNumber(
    rawItem.speedKmph ??
      rawItem.speed ??
      pickField(map, ['speedkmph', 'speed', 'currspeed', 'gpsspeed', 'velocity']) ??
      pickField(locMap, ['speedkmph', 'speed'])
  );
  const speedKmph = speedVal !== null ? Math.max(0, Math.round(speedVal)) : 0;

  const rawIsOnline =
    rawItem.isOnline !== undefined
      ? rawItem.isOnline
      : pickField(map, ['isonline', 'eposonline', 'online']);
  const isOnline = rawIsOnline !== undefined ? Boolean(rawIsOnline) : true;

  const rawOnBoard =
    rawItem.onBoardCount !== undefined
      ? parseFiniteNumber(rawItem.onBoardCount)
      : parseFiniteNumber(
          pickField(map, [
            'onboardcount',
            'onboard',
            'occupiedseats',
            'paxonboard',
            'currpassengers',
            'occupied',
            'bookedseats',
            'seated',
            'currentoccupancy',
          ]) ?? pickField(seatMap, ['onboardcount', 'onboard', 'occupied', 'occupiedseats'])
        );

  const rawAvailable =
    rawItem.availableSeats !== undefined
      ? parseFiniteNumber(rawItem.availableSeats)
      : parseFiniteNumber(
          pickField(map, [
            'availableseats',
            'vacantseats',
            'emptyseats',
            'freeseats',
            'remainingseats',
            'available',
            'vacant',
          ]) ?? pickField(seatMap, ['available', 'availableseats', 'vacant', 'vacantseats'])
        );

  const rawTotalSeats = parseFiniteNumber(
    rawItem.totalSeats ??
      pickField(map, ['totalseats', 'seatstotal', 'capacity', 'seatcapacity', 'maxseats']) ??
      pickField(seatMap, ['total', 'totalseats', 'capacity'])
  );

  const rawTotalBoarded =
    rawItem.totalPassengers !== undefined
      ? parseFiniteNumber(rawItem.totalPassengers)
      : parseFiniteNumber(
          pickField(map, [
            'totalpassengers',
            'totalboarded',
            'ticketsissuedtotal',
            'ticketsissued',
            'boardedtotal',
            'boardedcount',
            'cumulativetickets',
          ]) ?? pickField(seatMap, ['totalpassengers', 'totalboarded', 'boarded'])
        );

  let totalSeats;
  let onBoard;
  let availableSeats;

  const hasAnySeatData = rawOnBoard !== null || rawAvailable !== null;

  if (!hasAnySeatData) {
    totalSeats = rawTotalSeats !== null ? Math.max(1, Math.round(rawTotalSeats)) : 55;
    onBoard = null;
    availableSeats = null;
  } else if (rawOnBoard !== null && rawAvailable !== null) {
    onBoard = Math.max(0, Math.round(rawOnBoard));
    availableSeats = Math.max(0, Math.round(rawAvailable));
    totalSeats = Math.max(1, onBoard + availableSeats);
  } else if (rawOnBoard !== null) {
    totalSeats = rawTotalSeats !== null ? Math.max(1, Math.round(rawTotalSeats)) : 55;
    onBoard = Math.max(0, Math.min(totalSeats, Math.round(rawOnBoard)));
    availableSeats = Math.max(0, totalSeats - onBoard);
  } else {
    totalSeats = rawTotalSeats !== null ? Math.max(1, Math.round(rawTotalSeats)) : 55;
    availableSeats = Math.max(0, Math.min(totalSeats, Math.round(rawAvailable ?? 0)));
    onBoard = Math.max(0, totalSeats - availableSeats);
  }

  const hasEposSeats = onBoard !== null;

  if (hasEposSeats && availableSeats === null) {
    availableSeats = Math.max(0, totalSeats - onBoard);
  }

  const parsedOccPct = parseFiniteNumber(
    rawItem.occupancyPercent ?? pickField(map, ['occupancypercent', 'occupancypct', 'fillpercent'])
  );
  const occupancyPercent = hasEposSeats
    ? parsedOccPct !== null
      ? Math.max(0, Math.min(100, Math.round(parsedOccPct)))
      : Math.max(0, Math.min(100, Math.round((onBoard / Math.max(1, totalSeats)) * 100)))
    : null;

  const totalBoarded =
    rawTotalBoarded !== null
      ? Math.max(onBoard ?? 0, Math.round(rawTotalBoarded))
      : onBoard;

  const lastSyncTimestamp =
    parseEpochMs(rawItem.refreshedAt) ??
    parseEpochMs(rawItem.lastSyncMs) ??
    parseEpochMs(rawItem.locationTime) ??
    parseEpochMs(entryLastUpdated) ??
    parseEpochMs(
      pickField(map, [
        'refreshedat',
        'lastsyncms',
        'lastsynctimestamp',
        'locationtime',
        'lastupdated',
        'updatedat',
        'gpstime',
        'timestamp',
        'lastsynctime',
      ])
    );

  const lastUpdatedIso = lastSyncTimestamp ? new Date(lastSyncTimestamp).toISOString() : null;

  const parsedSyncSec = parseFiniteNumber(
    pickField(map, ['lastticketsyncsecago', 'epossyncsecago', 'lastsyncsec', 'syncage'])
  );
  const lastTicketSyncSecAgo =
    parsedSyncSec !== null
      ? Math.max(0, Math.round(parsedSyncSec))
      : lastSyncTimestamp !== null
        ? Math.max(0, Math.round((nowMs - lastSyncTimestamp) / 1000))
        : null;

  const parsedDistRem = parseFiniteNumber(
    pickField(map, ['distanceremainingkm', 'distremkm', 'remainingdistance', 'distancekm'])
  );
  const computedDistRem =
    parsedDistRem !== null
      ? Math.max(0, parsedDistRem)
      : destCoords
        ? Number((haversineKm([lat, lng], destCoords) * 1.15).toFixed(1))
        : null;

  const parsedEta = parseFiniteNumber(
    pickField(map, ['etaminutes', 'etamin', 'eta', 'expectedarrivalmin'])
  );
  const etaMinutes =
    parsedEta !== null
      ? Math.max(1, Math.round(parsedEta))
      : computedDistRem !== null
        ? Math.max(1, Math.round((computedDistRem / Math.max(20, speedKmph || 35)) * 60))
        : null;

  const parsedProgress = parseFiniteNumber(
    pickField(map, ['progresspct', 'progress', 'routeprogress'])
  );
  let progressPct = 0;
  if (parsedProgress !== null) {
    progressPct = Math.max(0, Math.min(100, Math.round(parsedProgress)));
  } else if (originCoords && destCoords) {
    const dFromOrigin = haversineKm(originCoords, [lat, lng]);
    const dToDest = haversineKm([lat, lng], destCoords);
    const total = dFromOrigin + dToDest;
    progressPct =
      total > 0 ? Math.max(0, Math.min(100, Math.round((dFromOrigin / total) * 100))) : 0;
  }

  const nextStopRaw = pickField(map, [
    'nextstop',
    'nextstopname',
    'upcomingstop',
    'currentstop',
    'stagename',
    'locationname',
  ]);
  const nextStop = String(nextStopRaw ?? destinationName).trim().slice(0, 64);

  return {
    serviceDocId: serviceDocId ? String(serviceDocId).slice(0, 64) : null,
    vehicleNo,
    oprsNo,
    serviceType,
    depotName,
    sourceName,
    destinationName,
    scheduleWindow,
    lat: Number(lat.toFixed(5)),
    lng: Number(lng.toFixed(5)),
    bearing,
    headingDeg: bearing,
    speedKmph,
    isOnline,
    onBoard,
    availableSeats,
    totalBoarded,
    totalSeats,
    occupancyPercent,
    hasEposSeats,
    crowdLevel: deriveCrowdLevel(onBoard, totalSeats, isOnline),
    lastSyncTimestamp,
    lastTicketSyncSecAgo,
    lastUpdated: lastUpdatedIso,
    etaMinutes,
    distanceRemainingKm: computedDistRem !== null ? Number(computedDistRem.toFixed(1)) : null,
    nextStop,
    progressPct,
  };
}

/**
 * Unified JSON normalizer supporting:
 * 1) Mode 1: Open Statewide APSRTC GTFS-RT (`{ header, entity: [...] }`) with 15 km highway corridor filter
 * 2) Mode 2/3: `/tracking/bulk/{originId}_{destId}` dictionary (`payload.buses[serviceDocId].data`)
 * 3) Flat vehicle arrays or nested envelopes.
 * Strictly deduplicates by vehicleNo (keeping newest timestamp) and NEVER fabricates dummy buses.
 */
export function normalizeBusJson(rawPayload, originId, destId, options = {}) {
  const {
    idOverrides = {},
    corridorPolylineOverride = null,
    corridorBufferKm = 10,
    upstreamBufferKm = 15,
    dropStaleOffline = true,
    originNameOverride = null,
    destNameOverride = null,
  } = options;

  const corridor = resolveCorridor(originId, destId, idOverrides);
  const rootMap = buildCaseInsensitiveMap(rawPayload);
  const rawRoute = pickField(rootMap, ['route', 'corridor', 'routeinfo']);
  const routeMap = buildCaseInsensitiveMap(rawRoute);

  const rawPolyline = normalizePolyline(
    pickField(routeMap, ['polyline', 'path', 'coordinates', 'geometry']) ??
      pickField(rootMap, ['polyline', 'routePolyline', 'path'])
  );

  const polyline =
    (Array.isArray(corridorPolylineOverride) && corridorPolylineOverride.length >= 2
      ? corridorPolylineOverride
      : null) ??
    rawPolyline ??
    corridor.polyline;

  const originCoords = polyline.length >= 2 ? polyline[0] : null;
  const destCoords = polyline.length >= 2 ? polyline[polyline.length - 1] : null;
  const nowMs = Date.now();

  const rawNormalizedBuses = [];
  let skippedInvalidCount = 0;
  let totalScheduledServices = 0;
  let statewideTotalVehicles = 0;

  // Format A: GTFS-RT Statewide Feed (`{ header, entity: [...] }`)
  if (isPlainObject(rawPayload) && Array.isArray(rawPayload.entity)) {
    statewideTotalVehicles = rawPayload.entity.length;
    for (const entity of rawPayload.entity) {
      const normalized = normalizeGtfsEntity(entity, {
        corridor,
        corridorPolyline: polyline,
        corridorBufferKm,
        originCoords,
        destCoords,
        nowMs,
      });
      if (normalized) {
        rawNormalizedBuses.push(normalized);
      } else {
        skippedInvalidCount += 1;
      }
    }
    totalScheduledServices = 0;
  } else if (isPlainObject(rawPayload) && isPlainObject(rawPayload.buses)) {
    // Format B: `/tracking/bulk/{originId}_{destId}` Dictionary Schema
    const entries = Object.entries(rawPayload.buses);
    const serviceCountNum = parseFiniteNumber(rawPayload.serviceCount);
    totalScheduledServices =
      serviceCountNum !== null && serviceCountNum > 0
        ? Math.round(serviceCountNum)
        : entries.length;

    entries.forEach(([serviceDocId, entry], idx) => {
      if (!isPlainObject(entry) || entry.data === null || entry.data === undefined) {
        skippedInvalidCount += 1;
        return;
      }

      const d = isPlainObject(entry.data) ? entry.data : null;
      if (!d) {
        skippedInvalidCount += 1;
        return;
      }

      const normalized = normalizeSingleBusRecord(d, {
        serviceDocId: entry.busServiceId ?? serviceDocId,
        entryLastUpdated: entry.lastUpdated ?? null,
        index: idx,
        corridor,
        originCoords,
        destCoords,
        nowMs,
      });

      if (normalized) {
        rawNormalizedBuses.push(normalized);
      } else {
        skippedInvalidCount += 1;
      }
    });
  } else {
    // Format C: Flat array or nested list envelope
    const flatList = extractFlatBusArray(rawPayload);
    const serviceCountNum = parseFiniteNumber(
      pickField(rootMap, ['servicecount', 'totalscheduledservices', 'scheduledcount'])
    );
    totalScheduledServices =
      serviceCountNum !== null && serviceCountNum > 0
        ? Math.round(serviceCountNum)
        : flatList.length;

    flatList.forEach((item, idx) => {
      if (isPlainObject(item) && item.data === null) {
        skippedInvalidCount += 1;
        return;
      }
      const unwrapped = isPlainObject(item) && isPlainObject(item.data) ? item.data : item;
      const normalized = normalizeSingleBusRecord(unwrapped, {
        serviceDocId: isPlainObject(item) ? item.busServiceId ?? item.serviceDocId ?? null : null,
        entryLastUpdated: isPlainObject(item) ? item.lastUpdated ?? null : null,
        index: idx,
        corridor,
        originCoords,
        destCoords,
        nowMs,
      });

      if (normalized) {
        rawNormalizedBuses.push(normalized);
      } else {
        skippedInvalidCount += 1;
      }
    });
  }

  // Strict deduplication by vehicleNo keeping newest refreshedAt / timestamp
  const dedupedBuses = deduplicateBuses(rawNormalizedBuses);

  // Filter out off-corridor stray buses (> corridorBufferKm from origin→destination segment/corridor)
  // and stale offline stationary buses (unless they carry live ePOS seat counts)
  let filteredOffCorridorCount = 0;
  const corridorFilteredBuses = dedupedBuses.filter((bus) => {
    if (dropStaleOffline && bus.isOnline === false && bus.speedKmph === 0 && !bus.hasEposSeats) {
      filteredOffCorridorCount += 1;
      return false;
    }

    if (corridorBufferKm > 0 && originCoords && destCoords) {
      const onCorridor = isPointOnCorridorOrApproaching(
        [bus.lat, bus.lng],
        originCoords,
        destCoords,
        polyline,
        corridorBufferKm,
        upstreamBufferKm
      );
      if (!onCorridor) {
        filteredOffCorridorCount += 1;
        return false;
      }
    }

    return true;
  });

  // Sort buses with live ePOS seat counts to the very top, then by ETA
  const buses = corridorFilteredBuses.sort((a, b) => {
    const eposDiff =
      Number(Boolean(b.hasEposSeats && b.onBoard !== null)) -
      Number(Boolean(a.hasEposSeats && a.onBoard !== null));
    if (eposDiff !== 0) return eposDiff;
    if (a.etaMinutes !== null && b.etaMinutes !== null) {
      return a.etaMinutes - b.etaMinutes;
    }
    return a.vehicleNo.localeCompare(b.vehicleNo);
  });

  const latestBusSyncMs = buses.reduce((max, b) => {
    if (b.lastSyncTimestamp !== null && b.lastSyncTimestamp > max) {
      return b.lastSyncTimestamp;
    }
    return max;
  }, 0);

  const gtfsHeaderTs =
    isPlainObject(rawPayload?.header) ? parseEpochMs(rawPayload.header.timestamp) : null;

  const rootLastUpdatedMs =
    gtfsHeaderTs ??
    parseEpochMs(
      pickField(rootMap, ['updatedat', 'lastupdated', 'timestamp', 'servertime', 'generatedat'])
    ) ??
    (latestBusSyncMs > 0 ? latestBusSyncMs : nowMs);

  const originName = String(
    originNameOverride ??
      pickField(routeMap, ['originname', 'fromname', 'sourcename']) ??
      pickField(rootMap, ['originname', 'fromname', 'sourcename']) ??
      corridor.originName
  ).slice(0, 64);

  const destName = String(
    destNameOverride ??
      pickField(routeMap, ['destname', 'destinationname', 'toname']) ??
      pickField(rootMap, ['destname', 'destinationname', 'toname']) ??
      corridor.destName
  ).slice(0, 64);

  const resolvedStops =
    Array.isArray(rawRoute?.stops) && rawRoute.stops.length >= 2
      ? rawRoute.stops
      : originCoords && destCoords && (originNameOverride || destNameOverride)
        ? [
            { name: originName, progress: 0, coords: originCoords },
            { name: destName, progress: 1, coords: destCoords },
          ]
        : corridor.stops;

  return {
    route: {
      originId: String(pickField(routeMap, ['originid', 'fromid']) ?? corridor.originId),
      originName,
      destId: String(pickField(routeMap, ['destid', 'destinationid', 'toid']) ?? corridor.destId),
      destName,
      distanceKm:
        parseFiniteNumber(pickField(routeMap, ['distancekm', 'distance'])) ?? corridor.distanceKm,
      polyline,
      stops: resolvedStops,
    },
    lastUpdated: new Date(rootLastUpdatedMs).toISOString(),
    totalScheduledServices,
    buses,
    meta: {
      parsedCount: buses.length,
      skippedInvalidCount,
      filteredOffCorridorCount,
      totalScheduledServices,
      statewideTotalVehicles,
    },
  };
}

export const normalizeTrackingPayload = normalizeBusJson;
