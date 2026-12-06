export type CrowdLevel = 'LOW' | 'MODERATE' | 'HIGH' | 'FULL' | 'OFFLINE';

export type FeedStatus = 'live' | 'empty' | 'error';

export interface RouteStop {
  name: string;
  progress: number;
  coords: [number, number];
}

export interface TrackingRoute {
  originId: string;
  originName: string;
  destId: string;
  destName: string;
  distanceKm: number;
  polyline: [number, number][];
  stops: RouteStop[];
}

export interface TrackedBus {
  serviceDocId: string | null;
  vehicleNo: string;
  oprsNo: string | null;
  serviceType: string;
  depotName: string | null;
  sourceName: string;
  destinationName: string;
  scheduleWindow: string | null;
  lat: number;
  lng: number;
  bearing: number;
  headingDeg: number;
  speedKmph: number;
  isOnline: boolean;
  onBoard: number | null;
  availableSeats: number | null;
  totalBoarded: number | null;
  totalSeats: number;
  occupancyPercent: number | null;
  hasEposSeats: boolean;
  crowdLevel: CrowdLevel;
  lastSyncTimestamp: number | null;
  lastTicketSyncSecAgo: number | null;
  lastUpdated: string | null;
  etaMinutes: number | null;
  distanceRemainingKm: number | null;
  nextStop: string;
  progressPct: number;
}

export interface TrackingResponse {
  status: FeedStatus;
  source: 'worker';
  message?: string;
  route: TrackingRoute;
  lastUpdated: string;
  totalScheduledServices: number;
  buses: TrackedBus[];
  meta?: {
    parsedCount: number;
    skippedInvalidCount: number;
    totalScheduledServices: number;
  };
}

export interface StationInfo {
  id: string;
  defaultId: string;
  name: string;
  shortName: string;
  district: string;
  region: string;
  coords: [number, number];
  verified: boolean;
  aliases?: string[];
}

export interface SelectedStop {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
}

export interface SavedCorridorItem {
  originId: string;
  destId: string;
  label: string;
}
