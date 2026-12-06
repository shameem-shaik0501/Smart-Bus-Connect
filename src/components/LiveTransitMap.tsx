import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Crosshair, Minus, Plus, RefreshCw } from 'lucide-react';
import type { TrackedBus, TrackingRoute } from '../types/tracking';
import {
  escapeHtml,
  formatBearingDirection,
  formatClockTime,
  getCrowdMeta,
  isAwaitingEposSync,
} from '../utils/crowd';

interface LiveTransitMapProps {
  route: TrackingRoute | null;
  buses: TrackedBus[];
  focusedBusNo: string | null;
  fitSignal: number;
  onSelectBus: (vehicleNo: string) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
}

function createBusMarkerIcon(bus: TrackedBus, isFocused: boolean): L.DivIcon {
  const hasSeats = bus.hasEposSeats && bus.onBoard !== null;
  const ticketsSold = hasSeats ? bus.onBoard : null;
  const seatsFree =
    hasSeats && ticketsSold !== null
      ? bus.availableSeats ?? Math.max(0, bus.totalSeats - ticketsSold)
      : null;
  const occPct =
    hasSeats && ticketsSold !== null
      ? bus.occupancyPercent ??
        Math.min(100, Math.round((ticketsSold / Math.max(1, bus.totalSeats)) * 100))
      : null;
  const meta = getCrowdMeta(
    bus.crowdLevel,
    hasSeats,
    bus.isOnline,
    bus.speedKmph,
    occPct
  );
  const bg = meta.markerFill;
  const safeBearing = ((Math.round(Number(bus.bearing) || 0) % 360) + 360) % 360;

  const puckShadow = isFocused
    ? 'box-shadow: 0 0 0 4px rgba(26,26,26,0.24), 0 6px 16px rgba(26,26,26,0.32);'
    : 'box-shadow: 0 3px 10px rgba(26,26,26,0.28);';

  const seatText =
    hasSeats && occPct !== null && ticketsSold !== null && seatsFree !== null
      ? `${occPct}% Full · ${ticketsSold} Filled / ${seatsFree} Vacant`
      : `No ePOS Tracking · ${bus.speedKmph} km/h`;

  const safeVehicle = escapeHtml(bus.vehicleNo);
  const safeSeat = escapeHtml(seatText);

  return L.divIcon({
    className: 'bus-marker-icon',
    html: `
      <div style="
        width:280px;
        height:68px;
        display:flex;
        flex-direction:column;
        align-items:center;
        justify-content:flex-end;
        pointer-events:none;
      ">
        <div style="
          pointer-events:auto;
          display:inline-flex;
          flex-direction:column;
          align-items:center;
          gap:1px;
          background:${isFocused ? '#1A1A1A' : '#F9F8F6'};
          color:${isFocused ? '#F9F8F6' : '#1A1A1A'};
          border:1.5px solid ${bg};
          border-radius:8px;
          padding:3px 8px;
          margin-bottom:4px;
          font-family:'JetBrains Mono',monospace;
          font-size:10px;
          font-weight:600;
          line-height:1.2;
          white-space:nowrap;
          box-shadow:0 3px 8px rgba(26,26,26,0.16);
        ">
          <span>${safeVehicle}</span>
          <span style="
            font-family:'JetBrains Mono',monospace;
            font-size:9.5px;
            font-weight:600;
            color:${isFocused ? '#F9F8F6' : bg};
            opacity:${isFocused ? '0.94' : '1'};
          ">${safeSeat}</span>
        </div>

        <div
          title="Heading ${safeBearing}°"
          style="
            pointer-events:auto;
            width:28px;
            height:28px;
            border-radius:999px;
            background:${bg};
            border:2.5px solid #F9F8F6;
            display:flex;
            align-items:center;
            justify-content:center;
            ${puckShadow}
          "
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            style="transform: rotate(${safeBearing}deg); transform-origin: center;"
            aria-hidden="true"
          >
            <path
              d="M12 2.5L19.5 20L12 16.2L4.5 20L12 2.5Z"
              fill="#F9F8F6"
            />
          </svg>
        </div>
      </div>
    `,
    iconSize: [280, 68],
    iconAnchor: [140, 54],
    popupAnchor: [0, -50],
  });
}

function createBusPopupHtml(bus: TrackedBus): string {
  const hasSeats = bus.hasEposSeats && bus.onBoard !== null;
  const ticketsSold = hasSeats ? bus.onBoard : null;
  const seatsFree =
    hasSeats && ticketsSold !== null
      ? bus.availableSeats ?? Math.max(0, bus.totalSeats - ticketsSold)
      : null;
  const occPct =
    hasSeats && ticketsSold !== null
      ? bus.occupancyPercent ??
        Math.min(100, Math.round((ticketsSold / Math.max(1, bus.totalSeats)) * 100))
      : null;
  const awaitingSync = isAwaitingEposSync(hasSeats, bus.isOnline, bus.speedKmph);
  const meta = getCrowdMeta(
    bus.crowdLevel,
    hasSeats,
    bus.isOnline,
    bus.speedKmph,
    occPct
  );
  const topRight =
    bus.etaMinutes !== null
      ? `${escapeHtml(bus.etaMinutes)} min ETA`
      : `${escapeHtml(bus.speedKmph)} km/h`;

  const syncText =
    bus.lastTicketSyncSecAgo !== null && bus.lastTicketSyncSecAgo < 3600
      ? `${escapeHtml(bus.lastTicketSyncSecAgo)}s sync`
      : bus.lastSyncTimestamp !== null
        ? escapeHtml(formatClockTime(bus.lastSyncTimestamp))
        : bus.lastUpdated
          ? escapeHtml(formatClockTime(bus.lastUpdated))
          : `${escapeHtml(bus.lat.toFixed(3))}, ${escapeHtml(bus.lng.toFixed(3))}`;

  const oprsHtml = bus.oprsNo
    ? `<span style="font-family:'JetBrains Mono',monospace;font-size:11px;color:#55595C;margin-left:6px;">${escapeHtml(bus.oprsNo)}</span>`
    : '';

  const depotWindowParts = [];
  if (bus.depotName) depotWindowParts.push(`${escapeHtml(bus.depotName)} Depot`);
  if (bus.scheduleWindow) depotWindowParts.push(escapeHtml(bus.scheduleWindow));
  const depotWindowHtml = depotWindowParts.length
    ? `<div style="font-size:11px;color:#55595C;margin-bottom:8px;">${depotWindowParts.join(' · ')}</div>`
    : '';

  const leftStatusText =
    hasSeats && occPct !== null && ticketsSold !== null && seatsFree !== null
      ? `${escapeHtml(occPct)}% Full · ${escapeHtml(ticketsSold)} Filled / ${escapeHtml(seatsFree)} Vacant`
      : `No ePOS Tracking · ${escapeHtml(bus.speedKmph)} km/h`;

  const progressBarHtml =
    hasSeats && occPct !== null
      ? `<div style="height:100%;width:${occPct}%;background:${meta.markerFill};border-radius:999px;"></div>`
      : awaitingSync
        ? `<div style="height:100%;width:100%;background:rgba(59,107,140,0.28);border-radius:999px;"></div>`
        : '';

  return `
    <div style="padding:14px 16px;font-family:'Plus Jakarta Sans',sans-serif;color:#1A1A1A;min-width:270px;">
      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:2px;">
        <div>
          <span style="font-family:'JetBrains Mono',monospace;font-weight:600;font-size:14px;letter-spacing:-0.01em;">
            ${escapeHtml(bus.vehicleNo)}
          </span>${oprsHtml}
        </div>
        <span style="font-family:'JetBrains Mono',monospace;font-weight:600;font-size:13px;color:#1A1A1A;white-space:nowrap;">
          ${topRight}
        </span>
      </div>
      <div style="font-size:12px;color:#55595C;margin-bottom:${depotWindowParts.length ? '3px' : '10px'};">
        ${escapeHtml(bus.serviceType)} · ${escapeHtml(bus.speedKmph)} km/h · ${escapeHtml(formatBearingDirection(bus.bearing))}
      </div>
      ${depotWindowHtml}
      <div style="background:#F4F6F8;border-radius:8px;padding:8px 10px;margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11.5px;font-weight:600;margin-bottom:5px;">
          <span style="color:${meta.markerFill};font-family:${hasSeats ? "'JetBrains Mono',monospace" : "'Plus Jakarta Sans',sans-serif"};">${leftStatusText}</span>
        </div>
        <div style="height:5px;background:rgba(26,26,26,0.1);border-radius:999px;overflow:hidden;">
          ${progressBarHtml}
        </div>
      </div>
      <div style="font-size:11px;color:#55595C;display:flex;justify-content:space-between;gap:8px;">
        <span>Next: <strong style="color:#1A1A1A;font-weight:600;">${escapeHtml(bus.nextStop)}</strong></span>
        <span style="font-family:'JetBrains Mono',monospace;">${syncText}</span>
      </div>
    </div>
  `;
}

function createTerminalIcon(kind: 'origin' | 'dest', label: string): L.DivIcon {
  const safeLabel = escapeHtml(label);
  const dotBg = kind === 'origin' ? '#1A1A1A' : '#708271';
  const tag = kind === 'origin' ? 'FROM' : 'TO';

  return L.divIcon({
    className: 'terminal-marker-icon',
    html: `
      <div style="display:flex;align-items:center;gap:6px;pointer-events:none;transform:translate(-10px,-10px);">
        <div style="
          width:18px;
          height:18px;
          border-radius:999px;
          background:#F9F8F6;
          border:4px solid ${dotBg};
          box-shadow:0 2px 8px rgba(26,26,26,0.22);
          flex-shrink:0;
        "></div>
        <div style="
          background:rgba(249,248,246,0.95);
          border:1px solid rgba(26,26,26,0.12);
          border-radius:8px;
          padding:3px 7px;
          font-size:11px;
          font-weight:600;
          color:#1A1A1A;
          white-space:nowrap;
          box-shadow:0 2px 6px rgba(26,26,26,0.08);
        ">
          <span style="color:#666A6E;font-size:9px;letter-spacing:0.04em;margin-right:4px;">${tag}</span>${safeLabel}
        </div>
      </div>
    `,
    iconSize: [140, 26],
    iconAnchor: [0, 0],
  });
}

export function LiveTransitMap({
  route,
  buses,
  focusedBusNo,
  fitSignal,
  onSelectBus,
  onRefresh,
  isRefreshing,
}: LiveTransitMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const busLayerRef = useRef<L.LayerGroup | null>(null);
  const markersByVehicleRef = useRef<Map<string, L.Marker>>(new Map());
  const lastFittedCorridorRef = useRef<string | null>(null);
  const lastFocusedHandledRef = useRef<string | null>(null);
  const onSelectBusRef = useRef(onSelectBus);

  onSelectBusRef.current = onSelectBus;

  const fitMapToCurrentData = (animate = true) => {
    const map = mapRef.current;
    if (!map) return;

    const points: [number, number][] = [];
    if (buses.length > 0) {
      buses.forEach((b) => points.push([b.lat, b.lng]));
    }
    if (route && route.polyline.length >= 2 && buses.length === 0) {
      route.polyline.forEach((pt) => points.push(pt));
    } else if (route && route.polyline.length >= 2 && buses.length > 0) {
      const firstBus = buses[0];
      const firstPoly = route.polyline[0];
      const latDiff = Math.abs(firstBus.lat - firstPoly[0]);
      const lngDiff = Math.abs(firstBus.lng - firstPoly[1]);
      if (latDiff < 1.5 && lngDiff < 1.5) {
        route.polyline.forEach((pt) => points.push(pt));
      }
    }

    if (points.length === 0) return;

    const isMobile = window.innerWidth < 1024;
    if (points.length === 1) {
      map.flyTo(points[0], 13, { duration: animate ? 0.65 : 0 });
      return;
    }

    const bounds = L.latLngBounds(points);
    map.fitBounds(bounds, {
      paddingTopLeft: isMobile ? [32, 92] : [48, 48],
      paddingBottomRight: isMobile ? [32, 220] : [48, 48],
      maxZoom: 14,
      animate,
    });
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [16.28, 80.52],
      zoom: 12,
      zoomControl: false,
      attributionControl: true,
    });

    // Standard keyless OpenStreetMap tiles
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    busLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      routeLayerRef.current = null;
      busLayerRef.current = null;
      markersByVehicleRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const routeLayer = routeLayerRef.current;
    if (!map || !routeLayer) return;

    routeLayer.clearLayers();
    if (!route || route.polyline.length < 2) return;

    L.polyline(route.polyline, {
      color: '#F9F8F6',
      weight: 9,
      opacity: 0.9,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(routeLayer);

    L.polyline(route.polyline, {
      color: '#1A1A1A',
      weight: 4,
      opacity: 0.85,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(routeLayer);

    L.polyline(route.polyline, {
      color: '#708271',
      weight: 2,
      opacity: 0.9,
      dashArray: '8 12',
    }).addTo(routeLayer);

    route.stops.forEach((stop, index) => {
      if (index === 0 || index === route.stops.length - 1) return;
      L.circleMarker(stop.coords, {
        radius: 5,
        color: '#1A1A1A',
        weight: 2,
        fillColor: '#F9F8F6',
        fillOpacity: 1,
      })
        .bindTooltip(escapeHtml(stop.name), {
          direction: 'top',
          offset: [0, -6],
        })
        .addTo(routeLayer);
    });

    const originCoords = route.polyline[0];
    const destCoords = route.polyline[route.polyline.length - 1];
    L.marker(originCoords, {
      icon: createTerminalIcon('origin', route.originName),
      interactive: false,
      zIndexOffset: 100,
    }).addTo(routeLayer);

    L.marker(destCoords, {
      icon: createTerminalIcon('dest', route.destName),
      interactive: false,
      zIndexOffset: 100,
    }).addTo(routeLayer);

    const corridorKey = `${route.originId}-${route.destId}-${route.polyline.length > 2 ? 'osrm' : 'direct'}`;
    if (lastFittedCorridorRef.current !== corridorKey) {
      lastFittedCorridorRef.current = corridorKey;
      lastFocusedHandledRef.current = null;
      if (!focusedBusNo) {
        fitMapToCurrentData(true);
      }
    }
  }, [route, focusedBusNo]);

  useEffect(() => {
    if (fitSignal > 0 && !focusedBusNo) {
      fitMapToCurrentData(true);
    }
  }, [fitSignal]);

  useEffect(() => {
    const busLayer = busLayerRef.current;
    if (!busLayer) return;

    const activeVehicles = new Set<string>();

    buses.forEach((bus) => {
      activeVehicles.add(bus.vehicleNo);
      const isFocused = focusedBusNo === bus.vehicleNo;
      const hasSeats = bus.hasEposSeats && bus.onBoard !== null;
      const zIndexOffset = isFocused ? 2000 : hasSeats ? 1000 : 500;
      const existing = markersByVehicleRef.current.get(bus.vehicleNo);

      if (existing) {
        existing.setLatLng([bus.lat, bus.lng]);
        existing.setIcon(createBusMarkerIcon(bus, isFocused));
        existing.setZIndexOffset(zIndexOffset);
        existing.setPopupContent(createBusPopupHtml(bus));
      } else {
        const marker = L.marker([bus.lat, bus.lng], {
          icon: createBusMarkerIcon(bus, isFocused),
          zIndexOffset,
        });
        marker.bindPopup(createBusPopupHtml(bus), {
          closeButton: true,
          autoPan: true,
          offset: [0, -6],
        });
        marker.on('click', () => {
          onSelectBusRef.current(bus.vehicleNo);
        });
        marker.addTo(busLayer);
        markersByVehicleRef.current.set(bus.vehicleNo, marker);
      }
    });

    for (const [veh, marker] of markersByVehicleRef.current.entries()) {
      if (!activeVehicles.has(veh)) {
        busLayer.removeLayer(marker);
        markersByVehicleRef.current.delete(veh);
      }
    }
  }, [buses, focusedBusNo]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!focusedBusNo) {
      lastFocusedHandledRef.current = null;
      map.closePopup();
      return;
    }

    const marker = markersByVehicleRef.current.get(focusedBusNo);
    const bus = buses.find((b) => b.vehicleNo === focusedBusNo);
    if (!marker || !bus) return;

    if (lastFocusedHandledRef.current !== focusedBusNo) {
      lastFocusedHandledRef.current = focusedBusNo;
      map.flyTo([bus.lat, bus.lng], Math.max(map.getZoom(), 13), {
        duration: 0.65,
      });
      marker.openPopup();
    }
  }, [focusedBusNo, buses]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#F4F6F8]">
      <div
        ref={containerRef}
        className="h-full w-full z-0"
        aria-label="Interactive live bus tracking map"
      />

      {/* Right-side touch-friendly map controls */}
      <div className="absolute right-3 top-20 lg:top-4 z-[400] flex flex-col gap-2">
        <div className="flex flex-col overflow-hidden rounded-xl border border-[#1A1A1A]/12 bg-[#F9F8F6]/95 shadow-sm backdrop-blur-sm">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label="Zoom in"
            className="flex h-11 w-11 items-center justify-center text-[#1A1A1A] transition-colors hover:bg-[#F4F6F8] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#1A1A1A]"
          >
            <Plus className="h-4 w-4" />
          </button>
          <div className="h-px bg-[#1A1A1A]/10" />
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label="Zoom out"
            className="flex h-11 w-11 items-center justify-center text-[#1A1A1A] transition-colors hover:bg-[#F4F6F8] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#1A1A1A]"
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => fitMapToCurrentData(true)}
          aria-label="Fit active buses and corridor on map"
          title="Fit corridor on map"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#1A1A1A]/12 bg-[#F9F8F6]/95 text-[#1A1A1A] shadow-sm backdrop-blur-sm transition-colors hover:bg-[#F4F6F8] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#1A1A1A]"
        >
          <Crosshair className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onRefresh}
          aria-label="Refresh live GPS and ticketing feed"
          title="Refresh feed"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#1A1A1A]/12 bg-[#F9F8F6]/95 text-[#1A1A1A] shadow-sm backdrop-blur-sm transition-colors hover:bg-[#F4F6F8] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#1A1A1A]"
        >
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Subtle Bottom-Left Legend on Desktop */}
      <div className="pointer-events-none absolute bottom-4 left-4 z-[400] hidden items-center gap-4 rounded-xl border border-[#1A1A1A]/10 bg-[#F9F8F6]/95 px-3.5 py-2 text-xs text-[#1A1A1A] shadow-sm backdrop-blur-sm lg:flex">
        <span className="flex items-center gap-1.5 font-medium">
          <span className="h-2.5 w-2.5 rounded-full bg-[#708271]" />
          &lt;60% Full
        </span>
        <span className="flex items-center gap-1.5 font-medium">
          <span className="h-2.5 w-2.5 rounded-full bg-[#B47A1E]" />
          60–85%
        </span>
        <span className="flex items-center gap-1.5 font-medium">
          <span className="h-2.5 w-2.5 rounded-full bg-[#C85A32]" />
          &gt;85% / Full
        </span>
        <span className="flex items-center gap-1.5 font-medium">
          <span className="h-2.5 w-2.5 rounded-full bg-[#4A6B85]" />
          No ePOS Tracking
        </span>
      </div>
    </div>
  );
}
