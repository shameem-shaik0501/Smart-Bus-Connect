import {
  DEFAULT_DEST_ID,
  DEFAULT_ORIGIN_ID,
  QUICK_CORRIDORS,
  STATIONS,
  findStationById,
} from '../data/stations.js';

export { DEFAULT_DEST_ID, DEFAULT_ORIGIN_ID, QUICK_CORRIDORS, STATIONS };

export const FEATURED_CORRIDORS = QUICK_CORRIDORS;

export function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Perpendicular distance in km from point P to segment AB using local equirectangular projection.
 */
export function pointToSegmentDistanceKm(point, segStart, segEnd) {
  const meanLatRad = (((segStart[0] + segEnd[0]) / 2) * Math.PI) / 180;
  const kmPerLat = 111.32;
  const kmPerLng = 111.32 * Math.cos(meanLatRad);

  const px = (point[1] - segStart[1]) * kmPerLng;
  const py = (point[0] - segStart[0]) * kmPerLat;
  const bx = (segEnd[1] - segStart[1]) * kmPerLng;
  const by = (segEnd[0] - segStart[0]) * kmPerLat;

  const lenSq = bx * bx + by * by;
  if (lenSq === 0) {
    return Math.hypot(px, py);
  }
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  const projX = t * bx;
  const projY = t * by;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Minimum distance in km from point P to a polyline (sampled for speed on long OSRM geometries).
 */
export function pointToPolylineDistanceKm(point, polyline) {
  if (!Array.isArray(polyline) || polyline.length === 0) return Infinity;
  if (polyline.length === 1) return haversineKm(point, polyline[0]);

  const step = Math.max(1, Math.floor(polyline.length / 48));
  let minDist = Infinity;
  let prev = polyline[0];

  for (let i = step; i < polyline.length; i += step) {
    const curr = polyline[i];
    const d = pointToSegmentDistanceKm(point, prev, curr);
    if (d < minDist) minDist = d;
    prev = curr;
  }

  const last = polyline[polyline.length - 1];
  if (prev !== last) {
    const d = pointToSegmentDistanceKm(point, prev, last);
    if (d < minDist) minDist = d;
  }

  return minDist;
}

/**
 * Checks whether a bus GPS point lies within `corridorBufferKm` (default 10 km) of the
 * origin -> destination segment/polyline OR within `upstreamBufferKm` (default 15 km)
 * upstream approaching `origin` along the parent highway corridor.
 */
export function isPointOnCorridorOrApproaching(
  point,
  originCoords,
  destCoords,
  polyline = null,
  corridorBufferKm = 10,
  upstreamBufferKm = 15
) {
  if (!originCoords || !destCoords) return true;

  // 1. Within 10 km of the active origin -> destination segment or OSRM polyline
  const segDistKm = pointToSegmentDistanceKm(point, originCoords, destCoords);
  const polyDistKm =
    Array.isArray(polyline) && polyline.length > 2
      ? pointToPolylineDistanceKm(point, polyline)
      : segDistKm;
  if (Math.min(segDistKm, polyDistKm) <= corridorBufferKm) {
    return true;
  }

  // 2. Within 15 km upstream of origin (approaching buses about to arrive at an intermediate boarding stage)
  if (upstreamBufferKm > 0) {
    const meanLatRad = (((originCoords[0] + destCoords[0]) / 2) * Math.PI) / 180;
    const kmPerLat = 111.32;
    const kmPerLng = 111.32 * Math.cos(meanLatRad);

    const px = (point[1] - originCoords[1]) * kmPerLng;
    const py = (point[0] - originCoords[0]) * kmPerLat;
    const bx = (destCoords[1] - originCoords[1]) * kmPerLng;
    const by = (destCoords[0] - originCoords[0]) * kmPerLat;
    const len = Math.hypot(bx, by);

    if (len > 0.05) {
      const ux = bx / len;
      const uy = by / len;
      const alongKm = px * ux + py * uy;
      const perpKm = Math.abs(px * -uy + py * ux);
      const distToOriginKm = Math.hypot(px, py);

      // Bus is behind/upstream of origin (alongKm <= 0), within 15 km of origin, and within 10 km laterally of corridor axis
      if (alongKm <= 0 && distToOriginKm <= upstreamBufferKm && perpKm <= corridorBufferKm) {
        return true;
      }
    } else if (haversineKm(point, originCoords) <= upstreamBufferKm) {
      return true;
    }
  }

  return false;
}

export function getStationById(id, idOverrides = {}) {
  return findStationById(id, idOverrides);
}

export function resolveCorridor(originId, destId, idOverrides = {}) {
  const originStation = findStationById(originId, idOverrides);
  const destStation = findStationById(destId, idOverrides);

  const originName = originStation ? originStation.shortName : `Stop ${originId}`;
  const destName = destStation ? destStation.shortName : `Stop ${destId}`;

  if (originStation && destStation) {
    const startCoords = originStation.coords;
    const endCoords = destStation.coords;
    const distanceKm = Number(Math.max(1, haversineKm(startCoords, endCoords) * 1.18).toFixed(1));
    return {
      originId: String(originId),
      originName,
      originFullName: originStation.name,
      destId: String(destId),
      destName,
      destFullName: destStation.name,
      distanceKm,
      polyline: [startCoords, endCoords],
      stops: [
        { name: originStation.name, progress: 0, coords: startCoords },
        { name: destStation.name, progress: 1, coords: endCoords },
      ],
    };
  }

  return {
    originId: String(originId),
    originName,
    originFullName: originName,
    destId: String(destId),
    destName,
    destFullName: destName,
    distanceKm: 0,
    polyline: [],
    stops: [],
  };
}
