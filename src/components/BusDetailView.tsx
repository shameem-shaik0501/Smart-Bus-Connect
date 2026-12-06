import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Link2, X } from 'lucide-react';
import type { TrackedBus, TrackingRoute } from '../types/tracking';
import {
  formatBearingDirection,
  formatClockTime,
  getOccupancyTone,
} from '../utils/crowd';

interface BusDetailViewProps {
  bus: TrackedBus;
  route: TrackingRoute;
  onBack: () => void;
  onCopyBusLink: () => void;
  copied: boolean;
}

export function BusDetailView({
  bus,
  route,
  onBack,
  onCopyBusLink,
  copied,
}: BusDetailViewProps) {
  const [showStops, setShowStops] = useState(false);

  const hasSeats = bus.hasEposSeats && bus.onBoard !== null;
  const filledSeats = hasSeats ? bus.onBoard : null;
  const vacantSeats =
    hasSeats && filledSeats !== null
      ? bus.availableSeats ?? Math.max(0, bus.totalSeats - filledSeats)
      : null;
  const occPct =
    hasSeats && filledSeats !== null
      ? bus.occupancyPercent ??
        Math.min(100, Math.round((filledSeats / Math.max(1, bus.totalSeats)) * 100))
      : null;

  const tone = occPct !== null ? getOccupancyTone(occPct) : null;
  const busProgress = bus.progressPct / 100;

  return (
    <div className="space-y-2">
      {/* Compact Selected Bus Header Bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-baseline gap-1.5 truncate">
          <span className="rounded bg-[#1A1A1A] px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-[#F9F8F6] shrink-0">
            Selected
          </span>
          <h2 className="font-mono text-sm font-bold tracking-tight text-[#1A1A1A] tabular-nums shrink-0">
            {bus.vehicleNo}
          </h2>
          <span className="truncate text-xs text-[#55595C]">{bus.serviceType}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span className="font-mono text-xs font-bold text-[#1A1A1A] tabular-nums mr-1">
            {bus.etaMinutes !== null ? `${bus.etaMinutes} min` : `${bus.speedKmph} km/h`}
          </span>

          <button
            type="button"
            onClick={onCopyBusLink}
            title="Copy direct link to this bus"
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#F9F8F6] px-2 text-[11px] font-semibold text-[#1A1A1A] border border-[#1A1A1A]/10 transition-colors hover:bg-[#1A1A1A]/5 whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-[#708271]" />
                <span className="text-[#708271]">Copied</span>
              </>
            ) : (
              <>
                <Link2 className="h-3 w-3" />
                <span>Link</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onBack}
            aria-label="Close selected bus summary"
            title="Close"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#F9F8F6] text-[#1A1A1A] border border-[#1A1A1A]/10 transition-colors hover:bg-[#1A1A1A]/8"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Live Seat Status Badge + Compact Inline Metrics */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {hasSeats && occPct !== null && filledSeats !== null && vacantSeats !== null && tone ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${tone.badgeClass}`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: tone.dotHex }}
                aria-hidden="true"
              />
              {occPct}% Full · {filledSeats} Filled / {vacantSeats} Vacant
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#4A6B85]/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#33516B] tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4A6B85]" aria-hidden="true" />
              No ePOS Tracking · {bus.speedKmph} km/h
            </span>
          )}

          {hasSeats && (
            <span className="font-mono text-[11px] text-[#55595C] tabular-nums">
              {bus.totalSeats} seats{bus.totalBoarded !== null ? ` · ${bus.totalBoarded} boarded` : ''}
            </span>
          )}
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1A1A1A]/10">
          {hasSeats && occPct !== null && tone ? (
            <div
              className={`h-full rounded-full transition-all duration-300 ${tone.barClass}`}
              style={{ width: `${occPct}%` }}
            />
          ) : (
            <div className="h-full w-full rounded-full bg-[#4A6B85]/22" />
          )}
        </div>
      </div>

      {/* Compact Telemetry + Optional Bounded Stops Toggle */}
      <div className="flex items-center justify-between gap-2 text-[11px] text-[#55595C]">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0 truncate">
          <span className="font-mono tabular-nums">{bus.speedKmph} km/h</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{formatBearingDirection(bus.bearing)}</span>
          {bus.distanceRemainingKm !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{bus.distanceRemainingKm} km left</span>
            </>
          )}
          {bus.lastSyncTimestamp !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatClockTime(bus.lastSyncTimestamp)}
              </span>
            </>
          )}
        </div>

        {route.stops.length > 0 && (
          <button
            type="button"
            onClick={() => setShowStops((prev) => !prev)}
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-[#1A1A1A] hover:bg-[#1A1A1A]/6"
          >
            <span>Stops</span>
            {showStops ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>
        )}
      </div>

      {/* Bounded Stop Timeline Drawer (Never Pushes Corridor List Off-Screen) */}
      {showStops && route.stops.length > 0 && (
        <ol className="max-h-28 overflow-y-auto rounded-lg bg-[#F9F8F6] px-2.5 py-2 border border-[#1A1A1A]/8 space-y-1.5">
          {route.stops.map((stop) => {
            const passed = stop.progress <= busProgress;
            const isNext = stop.name === bus.nextStop;
            const remainingFrac = Math.max(0, stop.progress - busProgress);
            const stopEta =
              remainingFrac > 0 && route.distanceKm > 0
                ? Math.max(
                    1,
                    Math.round(
                      ((remainingFrac * route.distanceKm) /
                        Math.max(18, bus.speedKmph || 35)) *
                        60
                    )
                  )
                : null;

            return (
              <li key={stop.name} className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isNext
                        ? 'bg-[#1A1A1A]'
                        : passed
                          ? 'bg-[#708271]'
                          : 'bg-[#1A1A1A]/25'
                    }`}
                  />
                  <span
                    className={`truncate ${
                      isNext
                        ? 'font-semibold text-[#1A1A1A]'
                        : passed
                          ? 'text-[#55595C]'
                          : 'text-[#1A1A1A]'
                    }`}
                  >
                    {stop.name}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[10.5px] text-[#55595C] tabular-nums">
                  {passed ? 'Passed' : stopEta !== null ? `~${stopEta} min` : 'Upcoming'}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
