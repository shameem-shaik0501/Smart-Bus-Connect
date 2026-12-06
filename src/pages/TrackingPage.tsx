import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Link2,
  Pencil,
  RefreshCw,
} from 'lucide-react';
import {
  QUICK_CORRIDORS,
  findStationById,
  getStationsWithOverrides,
} from '../../data/stations.js';
import { normalizeBusJson } from '../../utils/normalizeBusJson.js';
import type {
  SavedCorridorItem,
  SelectedStop,
  StationInfo,
  TrackingResponse,
} from '../types/tracking';
import {
  CANONICAL_PLACES,
  buildWorkerTrackingUrl,
  fetchAllPlacesCatalog,
  fetchOsrmCorridorGeometry,
  loadCachedPlacesCatalog,
  loadSavedCorridors,
  loadStationIdOverrides,
  pushRecentCorridor,
  saveStationIdOverrides,
  toggleFavoriteCorridor,
} from '../utils/liveData';
import { matchPlacesJsonToStations, type RawPlaceEntry } from '../utils/placeMatcher';
import { LiveTransitMap } from '../components/LiveTransitMap';
import { CorridorSelector } from '../components/CorridorSelector';
import { BusCard } from '../components/BusCard';
import { BusDetailView } from '../components/BusDetailView';
import { PlaceIdResolverModal } from '../components/PlaceIdResolverModal';
import { formatClockTime } from '../utils/crowd';

type BusFilter = 'all' | 'available' | 'online_epos' | 'pallevelugu' | 'express';
type SortMode = 'soonest' | 'seats' | 'speed';
type MobileDrawerState = 'peek' | 'half' | 'expanded';

const LIVE_POLL_INTERVAL_MS = 6000;

function resolveSelectedStop(
  stopId: string,
  stationsList: StationInfo[],
  catalogMap: Map<string, RawPlaceEntry>,
  prev?: SelectedStop
): SelectedStop {
  const cleanId = String(stopId).trim();
  const canonical = CANONICAL_PLACES[cleanId];
  if (canonical) {
    return {
      id: canonical.id,
      name: canonical.name,
      lat: canonical.lat,
      lng: canonical.lng,
    };
  }
  const matchedStation =
    stationsList.find((s) => s.id === cleanId) ||
    stationsList.find((s) => s.defaultId === cleanId) ||
    null;
  if (matchedStation) {
    return {
      id: matchedStation.id,
      name: matchedStation.name,
      lat: matchedStation.coords[0],
      lng: matchedStation.coords[1],
    };
  }
  const catalogHit = catalogMap.get(cleanId) ?? null;
  if (catalogHit) {
    return {
      id: catalogHit.id,
      name: catalogHit.name,
      lat: catalogHit.lat ?? null,
      lng: catalogHit.lng ?? null,
    };
  }
  if (prev && prev.id === cleanId) {
    return prev;
  }
  return {
    id: cleanId,
    name: `Stop ${cleanId}`,
    lat: null,
    lng: null,
  };
}

export function TrackingPage() {
  const { originId = '4851', destId = '14701' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const focusedBusNo = searchParams.get('bus')?.trim().toUpperCase() || null;

  const [idOverrides, setIdOverrides] = useState<Record<string, string>>(() =>
    loadStationIdOverrides()
  );
  const [coordOverrides, setCoordOverrides] = useState<Record<string, [number, number]>>({});
  const [placesCatalog, setPlacesCatalog] = useState<RawPlaceEntry[]>(
    () => loadCachedPlacesCatalog().places
  );
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(
    () => !loadCachedPlacesCatalog().isFresh
  );
  const [favoriteCorridors, setFavoriteCorridors] = useState<SavedCorridorItem[]>(() =>
    loadSavedCorridors('favorite')
  );
  const [recentCorridors, setRecentCorridors] = useState<SavedCorridorItem[]>(() =>
    loadSavedCorridors('recent')
  );

  const [osrmRoute, setOsrmRoute] = useState<{
    key: string;
    polyline: [number, number][];
    distanceKm: number;
  } | null>(null);

  const [workerTracking, setWorkerTracking] = useState<TrackingResponse | null>(null);
  const [isConnecting, setIsConnecting] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);

  const [isPlaceIdModalOpen, setIsPlaceIdModalOpen] = useState(false);
  const [filter, setFilter] = useState<BusFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('soonest');
  const [drawerState, setDrawerState] = useState<MobileDrawerState>('half');
  const [copiedLink, setCopiedLink] = useState(false);

  const copyTimerRef = useRef<number | null>(null);

  // Auto-load all 11,156 real APSRTC Place IDs once on startup and cache in localStorage (`smartbus_places_statewide_v1`)
  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingCatalog(true);
    fetchAllPlacesCatalog(controller.signal)
      .then((catalog) => {
        if (controller.signal.aborted) return;
        if (catalog.length > 0) {
          setPlacesCatalog(catalog);
          const baseStations = getStationsWithOverrides(loadStationIdOverrides()) as StationInfo[];
          const matched = matchPlacesJsonToStations(catalog, baseStations);
          if (matched.matches.length > 0) {
            const nextIdUpdates: Record<string, string> = {};
            const nextCoordUpdates: Record<string, [number, number]> = {};
            for (const m of matched.matches) {
              if (!m.alreadySame) {
                nextIdUpdates[m.defaultStationId] = m.matchedId;
              }
              if (m.matchedCoords) {
                nextCoordUpdates[m.defaultStationId] = m.matchedCoords;
                nextCoordUpdates[m.matchedId] = m.matchedCoords;
              }
            }
            if (Object.keys(nextCoordUpdates).length > 0) {
              setCoordOverrides((prev) => ({ ...prev, ...nextCoordUpdates }));
            }
            if (Object.keys(nextIdUpdates).length > 0) {
              setIdOverrides((prev) => {
                const merged = { ...nextIdUpdates, ...prev };
                saveStationIdOverrides(merged);
                return merged;
              });
            }
          }
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingCatalog(false);
      });

    return () => controller.abort();
  }, []);

  const placesById = useMemo(() => {
    const map = new Map<string, RawPlaceEntry>();
    for (const p of placesCatalog) {
      map.set(p.id, p);
    }
    return map;
  }, [placesCatalog]);

  const stations: StationInfo[] = useMemo(
    () => getStationsWithOverrides(idOverrides, coordOverrides) as StationInfo[],
    [idOverrides, coordOverrides]
  );

  // Full { id, name, lat, lng } stop objects for atomic selection and Swap (⇅) binding
  const [origin, setOrigin] = useState<SelectedStop>(() =>
    resolveSelectedStop(originId, stations, placesById)
  );
  const [destination, setDestination] = useState<SelectedStop>(() =>
    resolveSelectedStop(destId, stations, placesById)
  );

  // Keep origin & destination synced with URL route params and hydrated once the 11,156-stop catalog loads
  useEffect(() => {
    setOrigin((prev) => {
      const resolved = resolveSelectedStop(originId, stations, placesById, prev);
      if (
        prev.id === resolved.id &&
        prev.name === resolved.name &&
        prev.lat === resolved.lat &&
        prev.lng === resolved.lng
      ) {
        return prev;
      }
      return resolved;
    });
  }, [originId, stations, placesById]);

  useEffect(() => {
    setDestination((prev) => {
      const resolved = resolveSelectedStop(destId, stations, placesById, prev);
      if (
        prev.id === resolved.id &&
        prev.name === resolved.name &&
        prev.lat === resolved.lat &&
        prev.lng === resolved.lng
      ) {
        return prev;
      }
      return resolved;
    });
  }, [destId, stations, placesById]);

  const originStation = useMemo(
    () => (findStationById(origin.id, idOverrides, coordOverrides) as StationInfo | null),
    [origin.id, idOverrides, coordOverrides]
  );

  const destStation = useMemo(
    () => (findStationById(destination.id, idOverrides, coordOverrides) as StationInfo | null),
    [destination.id, idOverrides, coordOverrides]
  );

  const originCoords: [number, number] | null = useMemo(() => {
    if (origin.lat !== null && origin.lng !== null) return [origin.lat, origin.lng];
    return originStation ? originStation.coords : null;
  }, [origin.lat, origin.lng, originStation]);

  const destCoords: [number, number] | null = useMemo(() => {
    if (destination.lat !== null && destination.lng !== null) {
      return [destination.lat, destination.lng];
    }
    return destStation ? destStation.coords : null;
  }, [destination.lat, destination.lng, destStation]);

  const resolvedOriginName = originStation?.shortName ?? origin.name;
  const resolvedDestName = destStation?.shortName ?? destination.name;

  const quickCorridors: SavedCorridorItem[] = useMemo(() => {
    return QUICK_CORRIDORS.map((q) => {
      const o = findStationById(q.originId, idOverrides, coordOverrides) as StationInfo | null;
      const d = findStationById(q.destId, idOverrides, coordOverrides) as StationInfo | null;
      return {
        originId: o ? o.id : q.originId,
        destId: d ? d.id : q.destId,
        label: q.label,
      };
    });
  }, [idOverrides, coordOverrides]);

  const corridorKey = `${origin.id}_${destination.id}`;
  const activeOsrm = osrmRoute && osrmRoute.key === corridorKey ? osrmRoute : null;

  // Record recent corridor automatically when Origin/Destination changes
  useEffect(() => {
    const label = `${resolvedOriginName} → ${resolvedDestName}`;
    setRecentCorridors(
      pushRecentCorridor({ originId: origin.id, destId: destination.id, label })
    );
  }, [origin.id, destination.id, resolvedOriginName, resolvedDestName]);

  // Fetch driving highway geometry from OSRM for route polyline display
  useEffect(() => {
    if (!originCoords || !destCoords) {
      setOsrmRoute(null);
      return;
    }

    const controller = new AbortController();
    fetchOsrmCorridorGeometry(
      origin.id,
      destination.id,
      originCoords,
      destCoords,
      controller.signal
    ).then((res) => {
      if (res && !controller.signal.aborted) {
        setOsrmRoute({
          key: corridorKey,
          polyline: res.polyline,
          distanceKm: res.distanceKm,
        });
      }
    });

    return () => controller.abort();
  }, [origin.id, destination.id, corridorKey, originCoords, destCoords]);

  // Strict route-only live polling directly from SmartBus Connect Cloudflare Worker (zero statewide fallback)
  const fetchLiveCorridorBuses = useCallback(
    async (silent = false, signal?: AbortSignal) => {
      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsConnecting(true);
      }

      try {
        const workerUrl = buildWorkerTrackingUrl(origin.id, destination.id);
        const res = await fetch(workerUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal,
        });

        if (!res.ok) {
          throw new Error(`Live tracking API returned HTTP ${res.status}.`);
        }

        const rawData = await res.json();
        const fallbackPolyline =
          activeOsrm?.polyline ??
          (originCoords && destCoords ? [originCoords, destCoords] : null);

        // Keep buses within 10 km of origin→destination corridor segment OR within 15 km upstream approaching origin
        // (supports short intermediate highway stages) and drop stale offline stationary vehicles unless ePOS-synced
        const normalized = normalizeBusJson(rawData, origin.id, destination.id, {
          idOverrides,
          corridorPolylineOverride: fallbackPolyline,
          corridorBufferKm: 10,
          upstreamBufferKm: 15,
          dropStaleOffline: true,
          originNameOverride: resolvedOriginName,
          destNameOverride: resolvedDestName,
        });

        const hasBuses = normalized.buses.length > 0;
        const parsed: TrackingResponse = {
          status: hasBuses ? 'live' : 'empty',
          source: 'worker',
          message: hasBuses
            ? `${normalized.buses.length} live${normalized.totalScheduledServices > 0 ? ` / ${normalized.totalScheduledServices} scheduled` : ''} on this route.`
            : `0 live buses currently running for ${normalized.route.originName} (${origin.id}) → ${normalized.route.destName} (${destination.id}).`,
          ...(normalized as Omit<TrackingResponse, 'status' | 'source' | 'message'>),
        };

        setWorkerTracking(parsed);
        setFetchError(null);
        if (!silent && parsed.buses.length > 0) {
          setFitSignal((prev) => prev + 1);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setFetchError(
          err instanceof Error ? err.message : 'Unable to reach SmartBus Connect live API.'
        );
      } finally {
        setIsConnecting(false);
        setIsRefreshing(false);
      }
    },
    [
      origin.id,
      destination.id,
      idOverrides,
      activeOsrm,
      originCoords,
      destCoords,
      resolvedOriginName,
      resolvedDestName,
    ]
  );

  // 6-second live polling loop that pauses automatically when tab is hidden
  useEffect(() => {
    setWorkerTracking(null);
    setFetchError(null);

    const controller = new AbortController();
    fetchLiveCorridorBuses(false, controller.signal);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      fetchLiveCorridorBuses(true, controller.signal);
    }, LIVE_POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchLiveCorridorBuses(true, controller.signal);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      controller.abort();
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchLiveCorridorBuses]);

  // Active tracking payload with real OSRM driving geometry merged cleanly
  const activeTracking: TrackingResponse | null = useMemo(() => {
    if (!workerTracking) {
      if (originCoords && destCoords) {
        return {
          status: 'empty',
          source: 'worker',
          route: {
            originId: origin.id,
            originName: resolvedOriginName ?? `Stop ${origin.id}`,
            destId: destination.id,
            destName: resolvedDestName ?? `Stop ${destination.id}`,
            distanceKm: activeOsrm?.distanceKm ?? 0,
            polyline: activeOsrm?.polyline ?? [originCoords, destCoords],
            stops: [
              {
                name: originStation?.name ?? resolvedOriginName ?? `Stop ${origin.id}`,
                progress: 0,
                coords: originCoords,
              },
              {
                name: destStation?.name ?? resolvedDestName ?? `Stop ${destination.id}`,
                progress: 1,
                coords: destCoords,
              },
            ],
          },
          lastUpdated: new Date().toISOString(),
          totalScheduledServices: 0,
          buses: [],
        };
      }
      return null;
    }

    if (activeOsrm && workerTracking.route.polyline.length <= 2) {
      return {
        ...workerTracking,
        route: {
          ...workerTracking.route,
          polyline: activeOsrm.polyline,
          distanceKm: activeOsrm.distanceKm || workerTracking.route.distanceKm,
        },
      };
    }

    return workerTracking;
  }, [
    workerTracking,
    origin.id,
    destination.id,
    originCoords,
    destCoords,
    originStation,
    destStation,
    resolvedOriginName,
    resolvedDestName,
    activeOsrm,
  ]);

  // Expand mobile drawer slightly when deep-linked to a specific bus
  useEffect(() => {
    if (focusedBusNo) {
      setDrawerState((prev) => (prev === 'peek' ? 'half' : prev));
    }
  }, [focusedBusNo]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleChangeCorridor = useCallback(
    (newOriginId: string, newDestId: string) => {
      const nextOrigin = resolveSelectedStop(newOriginId, stations, placesById);
      const nextDest = resolveSelectedStop(newDestId, stations, placesById);
      setOrigin(nextOrigin);
      setDestination(nextDest);
      navigate(`/tracking/${encodeURIComponent(nextOrigin.id)}/${encodeURIComponent(nextDest.id)}`);
    },
    [navigate, stations, placesById]
  );

  const handleSelectOrigin = useCallback(
    (nextOrigin: SelectedStop) => {
      if (nextOrigin.id === destination.id) return;
      setOrigin(nextOrigin);
      navigate(`/tracking/${encodeURIComponent(nextOrigin.id)}/${encodeURIComponent(destination.id)}`);
    },
    [destination.id, navigate]
  );

  const handleSelectDestination = useCallback(
    (nextDest: SelectedStop) => {
      if (nextDest.id === origin.id) return;
      setDestination(nextDest);
      navigate(`/tracking/${encodeURIComponent(origin.id)}/${encodeURIComponent(nextDest.id)}`);
    },
    [origin.id, navigate]
  );

  // Atomically swap complete { id, name, lat, lng } origin and destination objects
  const handleSwapStops = useCallback(() => {
    const nextOrigin: SelectedStop = { ...destination };
    const nextDest: SelectedStop = { ...origin };
    setOrigin(nextOrigin);
    setDestination(nextDest);
    navigate(`/tracking/${encodeURIComponent(nextOrigin.id)}/${encodeURIComponent(nextDest.id)}`);
  }, [origin, destination, navigate]);

  const handleToggleFavorite = useCallback(() => {
    const label = `${resolvedOriginName} → ${resolvedDestName}`;
    setFavoriteCorridors(
      toggleFavoriteCorridor({ originId: origin.id, destId: destination.id, label })
    );
  }, [origin.id, destination.id, resolvedOriginName, resolvedDestName]);

  const handleSaveSinglePlaceIdPair = useCallback(
    (updates: Record<string, string>, nextOriginId: string, nextDestId: string) => {
      setIdOverrides((prev) => {
        const next = { ...prev, ...updates };
        if (originStation && nextOriginId === originStation.defaultId) {
          delete next[originStation.defaultId];
        }
        if (destStation && nextDestId === destStation.defaultId) {
          delete next[destStation.defaultId];
        }
        saveStationIdOverrides(next);
        return next;
      });
      if (nextOriginId !== origin.id || nextDestId !== destination.id) {
        navigate(`/tracking/${encodeURIComponent(nextOriginId)}/${encodeURIComponent(nextDestId)}`);
      } else {
        fetchLiveCorridorBuses(false);
      }
    },
    [originStation, destStation, origin.id, destination.id, navigate, fetchLiveCorridorBuses]
  );

  const handleResetPlaceIdOverride = useCallback(
    (defaultStationId: string, role: 'origin' | 'dest') => {
      setIdOverrides((prev) => {
        const next = { ...prev };
        delete next[defaultStationId];
        saveStationIdOverrides(next);
        return next;
      });
      if (role === 'origin') {
        navigate(`/tracking/${encodeURIComponent(defaultStationId)}/${encodeURIComponent(destination.id)}`);
      } else {
        navigate(`/tracking/${encodeURIComponent(origin.id)}/${encodeURIComponent(defaultStationId)}`);
      }
    },
    [navigate, origin.id, destination.id]
  );

  const handleApplyBulkPlaceIdOverrides = useCallback(
    (updates: Record<string, string>, nextOriginId?: string, nextDestId?: string) => {
      setIdOverrides((prev) => {
        const next = { ...prev, ...updates };
        saveStationIdOverrides(next);
        return next;
      });
      const resolvedOrigin = nextOriginId || origin.id;
      const resolvedDest = nextDestId || destination.id;
      if (resolvedOrigin !== origin.id || resolvedDest !== destination.id) {
        navigate(`/tracking/${encodeURIComponent(resolvedOrigin)}/${encodeURIComponent(resolvedDest)}`);
      } else {
        fetchLiveCorridorBuses(false);
      }
    },
    [origin.id, destination.id, navigate, fetchLiveCorridorBuses]
  );

  const handleAutoResolvePlaces = useCallback(
    (entries: RawPlaceEntry[]) => {
      if (!entries.length) return;
      setPlacesCatalog((prev) => {
        const byId = new Map<string, RawPlaceEntry>();
        for (const p of prev) byId.set(p.id, p);
        for (const e of entries) byId.set(e.id, e);
        return Array.from(byId.values());
      });

      const preview = matchPlacesJsonToStations(entries, stations);
      if (preview.matches.length === 0) return;

      const updates: Record<string, string> = {};
      const nextCoords: Record<string, [number, number]> = {};
      for (const m of preview.matches) {
        if (!m.alreadySame) {
          updates[m.defaultStationId] = m.matchedId;
        }
        if (m.matchedCoords) {
          nextCoords[m.defaultStationId] = m.matchedCoords;
          nextCoords[m.matchedId] = m.matchedCoords;
        }
      }

      if (Object.keys(nextCoords).length > 0) {
        setCoordOverrides((prev) => ({ ...prev, ...nextCoords }));
      }

      if (Object.keys(updates).length > 0) {
        setIdOverrides((prev) => {
          const next = { ...prev, ...updates };
          saveStationIdOverrides(next);
          return next;
        });
      }
    },
    [stations]
  );

  const handleSelectBus = useCallback(
    (vehicleNo: string) => {
      const next = new URLSearchParams(searchParams);
      next.set('bus', vehicleNo);
      setSearchParams(next, { replace: false });
      setDrawerState('half');
    },
    [searchParams, setSearchParams]
  );

  const handleClearFocusedBus = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('bus');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleCopyCanonicalLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      // Clipboard fallback
    }
    setCopiedLink(true);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2000);
  }, []);

  const isCurrentFavorite = useMemo(
    () => favoriteCorridors.some((f) => f.originId === origin.id && f.destId === destination.id),
    [favoriteCorridors, origin.id, destination.id]
  );

  const liveCount = activeTracking?.buses.length ?? 0;

  const headerStatusLabel =
    isConnecting && liveCount === 0
      ? 'Connecting'
      : liveCount > 0
        ? 'Live · 6s Auto-Sync'
        : 'No Buses Running';

  const headerStatusTone =
    headerStatusLabel === 'Connecting'
      ? 'text-[#55595C]'
      : headerStatusLabel === 'No Buses Running'
        ? 'text-[#C85A32]'
        : 'text-[#708271]';

  // Filter & Sort Pipeline
  const filteredBuses = useMemo(() => {
    const list = activeTracking?.buses ?? [];
    const filtered = list.filter((bus) => {
      if (filter === 'available') {
        return bus.hasEposSeats && bus.availableSeats !== null && bus.availableSeats > 0;
      }
      if (filter === 'online_epos') {
        return bus.hasEposSeats;
      }
      if (filter === 'pallevelugu') {
        return bus.serviceType.toLowerCase().includes('palle');
      }
      if (filter === 'express') {
        const lower = bus.serviceType.toLowerCase();
        return (
          lower.includes('express') ||
          lower.includes('deluxe') ||
          lower.includes('luxury') ||
          lower.includes('ac') ||
          lower.includes('metro')
        );
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      // Always show live ePOS-synced buses first in the corridor list
      const eposDiff = Number(b.hasEposSeats && b.onBoard !== null) - Number(a.hasEposSeats && a.onBoard !== null);
      if (eposDiff !== 0) return eposDiff;

      if (sortMode === 'seats') {
        const aSeats = a.hasEposSeats && a.availableSeats !== null ? a.availableSeats : -1;
        const bSeats = b.hasEposSeats && b.availableSeats !== null ? b.availableSeats : -1;
        return bSeats - aSeats || (a.etaMinutes ?? 999) - (b.etaMinutes ?? 999);
      }
      if (sortMode === 'speed') {
        return b.speedKmph - a.speedKmph || (a.etaMinutes ?? 999) - (b.etaMinutes ?? 999);
      }
      return (
        (a.etaMinutes ?? 999) - (b.etaMinutes ?? 999) ||
        (a.distanceRemainingKm ?? 999) - (b.distanceRemainingKm ?? 999)
      );
    });
  }, [activeTracking, filter, sortMode]);

  const focusedBus = useMemo(() => {
    if (!focusedBusNo || !activeTracking) return null;
    return activeTracking.buses.find((b) => b.vehicleNo === focusedBusNo) ?? null;
  }, [focusedBusNo, activeTracking]);

  const totalOpenSeats = useMemo(() => {
    return (activeTracking?.buses ?? []).reduce(
      (sum, b) => sum + (b.hasEposSeats && b.availableSeats !== null ? b.availableSeats : 0),
      0
    );
  }, [activeTracking]);

  const eposSeatBusCount = useMemo(() => {
    return (activeTracking?.buses ?? []).filter((b) => b.hasEposSeats).length;
  }, [activeTracking]);

  const totalScheduledServices =
    activeTracking?.totalScheduledServices ??
    activeTracking?.meta?.totalScheduledServices ??
    0;

  const liveSummaryText =
    totalScheduledServices > 0
      ? `${liveCount} live / ${totalScheduledServices} scheduled`
      : `${liveCount} live ${liveCount === 1 ? 'bus' : 'buses'}`;

  const originName =
    resolvedOriginName ??
    activeTracking?.route.originName ??
    `Stop ${origin.id}`;
  const destName =
    resolvedDestName ??
    activeTracking?.route.destName ??
    `Stop ${destination.id}`;

  useEffect(() => {
    document.title = `${originName} → ${destName} | SmartBus Connect`;
  }, [originName, destName]);

  const cycleDrawerState = () => {
    setDrawerState((prev) => {
      if (prev === 'peek') return 'half';
      if (prev === 'half') return 'expanded';
      return 'peek';
    });
  };

  const drawerHeightClass =
    drawerState === 'expanded'
      ? 'h-[80dvh]'
      : drawerState === 'half'
        ? 'h-[48dvh]'
        : 'h-[124px]';

  const renderDrawerBody = () => (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden">
      {/* 1. Fixed Searchable 11,156-Stop APSRTC Corridor Selector */}
      <div className="shrink-0 px-4 pt-3 pb-2.5 border-b border-[#1A1A1A]/8">
        <CorridorSelector
          origin={origin}
          destination={destination}
          originStation={originStation}
          destStation={destStation}
          stations={stations}
          placesCatalog={placesCatalog}
          isLoadingCatalog={isLoadingCatalog}
          quickCorridors={quickCorridors}
          favoriteCorridors={favoriteCorridors}
          recentCorridors={recentCorridors}
          isCurrentFavorite={isCurrentFavorite}
          onSelectOrigin={handleSelectOrigin}
          onSelectDestination={handleSelectDestination}
          onChangeCorridorById={handleChangeCorridor}
          onSwapStops={handleSwapStops}
          onToggleFavorite={handleToggleFavorite}
          onOpenPlaceIdModal={() => setIsPlaceIdModalOpen(true)}
          onAutoResolvePlaces={handleAutoResolvePlaces}
          onCopyShareLink={handleCopyCanonicalLink}
          copied={copiedLink}
        />
      </div>

      {/* 2. Pinned Compact Selected Bus Summary (Never pushes the corridor list off-screen) */}
      {focusedBus && activeTracking && (
        <div className="shrink-0 border-b border-[#1A1A1A]/10 bg-[#F4F6F8] px-4 py-2.5">
          <BusDetailView
            bus={focusedBus}
            route={activeTracking.route}
            onBack={handleClearFocusedBus}
            onCopyBusLink={handleCopyCanonicalLink}
            copied={copiedLink}
          />
        </div>
      )}

      {/* 3. Dedicated Scrollable Full Corridor Bus List / Table */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3">
        {isConnecting && liveCount === 0 && !fetchError ? (
          <div className="space-y-2.5" aria-busy="true">
            <p className="text-xs font-medium text-[#55595C]">
              Loading live buses for {originName} → {destName}…
            </p>
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-20 rounded-xl bg-[#F4F6F8] animate-pulse" />
            ))}
          </div>
        ) : liveCount === 0 ? (
          <div className="rounded-2xl bg-[#F4F6F8] p-5 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#C85A32]">
                  Corridor Live Feed (10 km)
                </span>
                {activeTracking?.lastUpdated && (
                  <span className="font-mono text-[11px] text-[#55595C] tabular-nums">
                    Checked {formatClockTime(activeTracking.lastUpdated)}
                  </span>
                )}
              </div>
              <h2 className="mt-1.5 text-base font-bold text-[#1A1A1A]">
                0 live buses running for {originName} ({origin.id}) → {destName} ({destination.id})
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#55595C]">
                {fetchError
                  ? fetchError
                  : `No active APSRTC buses are currently reporting along ${originName} → ${destName}. SmartBus Connect re-checks automatically every 6 seconds.`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => fetchLiveCorridorBuses(false)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1A1A1A] px-4 text-xs font-semibold text-[#F9F8F6] hover:bg-[#1A1A1A]/90 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                Refresh Now
              </button>

              <button
                type="button"
                onClick={() => setIsPlaceIdModalOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#1A1A1A]/15 bg-[#F9F8F6] px-4 text-xs font-semibold text-[#1A1A1A] hover:bg-[#1A1A1A]/5 whitespace-nowrap"
              >
                <Pencil className="h-3.5 w-3.5" />
                Place ID
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Corridor Summary Metrics */}
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-xs text-[#55595C]">
                <span className="font-semibold text-[#1A1A1A] font-mono tabular-nums">
                  {liveSummaryText}
                </span>
                {eposSeatBusCount > 0 && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="font-semibold text-[#708271] font-mono tabular-nums">
                      {totalOpenSeats} vacant seats
                    </span>
                  </>
                )}
                {activeTracking?.route.distanceKm ? (
                  <>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {activeTracking.route.distanceKm} km
                    </span>
                  </>
                ) : null}
              </div>

              {activeTracking?.lastUpdated && (
                <span className="font-mono text-[11px] text-[#55595C] tabular-nums">
                  {formatClockTime(activeTracking.lastUpdated)}
                </span>
              )}
            </div>

            {/* Filter & Sort Controls */}
            <div className="space-y-2">
              <div
                className="flex items-center gap-1 overflow-x-auto rounded-xl bg-[#F4F6F8] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                role="group"
                aria-label="Filter buses"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'available', label: 'Vacant Seats' },
                    { id: 'online_epos', label: 'With ePOS' },
                    { id: 'pallevelugu', label: 'Pallevelugu' },
                    { id: 'express', label: 'Express / Deluxe' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      filter === tab.id
                        ? 'bg-[#F9F8F6] text-[#1A1A1A] shadow-xs'
                        : 'text-[#55595C] hover:text-[#1A1A1A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#55595C]">
                  Corridor Table · <strong className="font-mono text-[#1A1A1A]">{filteredBuses.length}</strong> of{' '}
                  <span className="font-mono">{liveCount}</span> active
                </span>

                <label className="inline-flex items-center gap-1.5 text-xs text-[#55595C]">
                  <span className="sr-only">Sort buses</span>
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    className="h-7 rounded-lg bg-[#F4F6F8] px-2 text-xs font-medium text-[#1A1A1A] focus:outline-none cursor-pointer"
                  >
                    <option value="soonest">Sort: Soonest / Closest</option>
                    <option value="seats">Sort: Most Vacant Seats</option>
                    <option value="speed">Sort: Fastest Speed</option>
                  </select>
                </label>
              </div>
            </div>

            {/* Unmatched ?bus= query notice */}
            {focusedBusNo && !focusedBus && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F4F6F8] px-3 py-2 text-xs text-[#55595C]">
                <span>
                  Bus <strong className="font-mono text-[#1A1A1A]">{focusedBusNo}</strong> is not reporting on this corridor.
                </span>
                <button
                  type="button"
                  onClick={handleClearFocusedBus}
                  className="font-semibold text-[#1A1A1A] underline underline-offset-2 shrink-0"
                >
                  Clear
                </button>
              </div>
            )}

            {/* Full Corridor Bus List / Table */}
            {filteredBuses.length === 0 ? (
              <div className="rounded-2xl bg-[#F4F6F8] p-5 text-center">
                <p className="text-sm font-semibold text-[#1A1A1A]">
                  No buses match this filter
                </p>
                <p className="mt-1 text-xs text-[#55595C]">
                  {filter === 'available' || filter === 'online_epos'
                    ? 'Active buses on this corridor currently have No ePOS Tracking; switch to All to view live GPS buses.'
                    : 'Reset the filter to view all live buses on this corridor.'}
                </p>
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="mt-3 inline-flex h-9 items-center rounded-xl bg-[#1A1A1A] px-4 text-xs font-semibold text-[#F9F8F6]"
                >
                  Show All Buses
                </button>
              </div>
            ) : (
              <div className="space-y-2 pb-5" role="list" aria-label="Active corridor buses">
                {filteredBuses.map((bus) => (
                  <div key={bus.vehicleNo} role="listitem">
                    <BusCard
                      bus={bus}
                      isSelected={focusedBusNo === bus.vehicleNo}
                      onSelect={handleSelectBus}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#F9F8F6] text-[#1A1A1A]">
      {/* TOP HEADER BAR (Desktop: clean Brand | Live Route Status | Share Route) */}
      <header className="hidden lg:flex h-14 shrink-0 items-center justify-between gap-8 border-b border-[#1A1A1A]/10 bg-[#F9F8F6] px-6 z-30">
        <a
          href="/tracking/4851/14701"
          onClick={(e) => {
            e.preventDefault();
            handleChangeCorridor('4851', '14701');
          }}
          className="text-base font-bold tracking-tight text-[#1A1A1A] whitespace-nowrap shrink-0"
        >
          SmartBus Connect
        </a>

        <div className="flex items-center gap-2.5 text-xs whitespace-nowrap min-w-0">
          <span className={`font-semibold ${headerStatusTone}`}>
            {headerStatusLabel}
          </span>
          <span className="text-[#1A1A1A]/25" aria-hidden="true">
            ·
          </span>
          <span className="font-medium text-[#1A1A1A] truncate">
            {originName} → {destName}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyCanonicalLink}
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#1A1A1A] px-3.5 text-xs font-semibold text-[#F9F8F6] transition-colors hover:bg-[#1A1A1A]/90 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A1A1A]"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#9BB09D]" />
                <span>Link Copied</span>
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5" />
                <span>Share Route</span>
              </>
            )}
          </button>
        </div>
      </header>

      <div className="relative flex flex-1 min-h-0 w-full overflow-hidden">
        {/* DESKTOP SIDE DRAWER */}
        <aside
          aria-label="Corridor selector and live bus roster"
          className="hidden lg:flex lg:w-[432px] xl:w-[456px] shrink-0 flex-col border-r border-[#1A1A1A]/10 bg-[#F9F8F6] z-20"
        >
          {renderDrawerBody()}
        </aside>

        {/* FULL-HEIGHT INTERACTIVE MAP */}
        <main className="relative flex-1 h-full w-full min-w-0">
          {/* MOBILE COMPACT TOP BAR */}
          <div className="pointer-events-none absolute inset-x-0 top-3 z-[450] flex justify-center px-3 lg:hidden">
            <div className="pointer-events-auto flex h-12 w-full max-w-md items-center justify-between gap-2 rounded-2xl border border-[#1A1A1A]/12 bg-[#F9F8F6]/95 px-3 shadow-sm backdrop-blur-md">
              <button
                type="button"
                onClick={() => setDrawerState('expanded')}
                className="flex min-w-0 flex-1 flex-col text-left leading-tight"
                aria-label="Open corridor selector"
              >
                <span className="truncate text-xs font-bold text-[#1A1A1A]">
                  {originName} → {destName}
                </span>
                <span className={`truncate text-[11px] font-semibold ${headerStatusTone}`}>
                  {headerStatusLabel}
                </span>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleSwapStops}
                  aria-label="Swap stops"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-[#1A1A1A] hover:bg-[#F4F6F8]"
                >
                  <ArrowLeftRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleCopyCanonicalLink}
                  aria-label="Copy shareable route link"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-[#1A1A1A] hover:bg-[#F4F6F8]"
                >
                  {copiedLink ? (
                    <Check className="h-4 w-4 text-[#708271]" />
                  ) : (
                    <Link2 className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </div>

          <LiveTransitMap
            route={activeTracking?.route ?? null}
            buses={filteredBuses}
            focusedBusNo={focusedBusNo}
            fitSignal={fitSignal}
            onSelectBus={handleSelectBus}
            onRefresh={() => fetchLiveCorridorBuses(true)}
            isRefreshing={isRefreshing}
          />

          {/* MOBILE SMOOTH BOTTOM DRAWER */}
          <section
            aria-label="Active buses and seat occupancy drawer"
            className={`lg:hidden fixed inset-x-0 bottom-0 z-[500] flex flex-col rounded-t-3xl border-t border-[#1A1A1A]/12 bg-[#F9F8F6] shadow-[0_-10px_30px_-12px_rgba(26,26,26,0.18)] transition-all duration-200 ${drawerHeightClass}`}
          >
            <button
              type="button"
              onClick={cycleDrawerState}
              aria-label={
                drawerState === 'expanded'
                  ? 'Collapse bus drawer'
                  : 'Expand bus drawer'
              }
              className="flex w-full shrink-0 flex-col items-center px-5 pt-2.5 pb-2.5 text-left"
            >
              <span className="h-1 w-10 rounded-full bg-[#1A1A1A]/20" />
              <div className="mt-2 flex w-full items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#1A1A1A] truncate">
                    {focusedBus
                      ? `${focusedBus.vehicleNo}${focusedBus.etaMinutes !== null ? ` · ${focusedBus.etaMinutes} min ETA` : ''}`
                      : liveCount > 0
                        ? `${liveSummaryText}${eposSeatBusCount > 0 ? ` · ${totalOpenSeats} vacant seats` : ''}`
                        : '0 live buses running on this route'}
                  </div>
                  <div className="text-xs text-[#55595C] truncate">
                    {originName} to {destName}
                    {activeTracking?.lastUpdated
                      ? ` · ${formatClockTime(activeTracking.lastUpdated)}`
                      : ''}
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F4F6F8] text-[#1A1A1A]">
                  {drawerState === 'expanded' ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronUp className="h-4 w-4" />
                  )}
                </span>
              </div>
            </button>

            {drawerState !== 'peek' && renderDrawerBody()}
          </section>
        </main>
      </div>

      {/* APSRTC Place ID Resolver */}
      <PlaceIdResolverModal
        isOpen={isPlaceIdModalOpen}
        onClose={() => setIsPlaceIdModalOpen(false)}
        originId={origin.id}
        destId={destination.id}
        originStation={originStation}
        destStation={destStation}
        stations={stations}
        placesCatalog={placesCatalog}
        idOverrides={idOverrides}
        onSaveSinglePair={handleSaveSinglePlaceIdPair}
        onResetOverride={handleResetPlaceIdOverride}
        onApplyBulkOverrides={handleApplyBulkPlaceIdOverrides}
        onAutoResolvePlaces={handleAutoResolvePlaces}
      />
    </div>
  );
}
