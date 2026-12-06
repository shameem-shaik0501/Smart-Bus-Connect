import { ChevronRight } from 'lucide-react';
import type { TrackedBus } from '../types/tracking';
import { formatClockTime, getOccupancyTone } from '../utils/crowd';

interface BusCardProps {
  bus: TrackedBus;
  isSelected: boolean;
  onSelect: (vehicleNo: string) => void;
}

export function BusCard({ bus, isSelected, onSelect }: BusCardProps) {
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

  const syncLabel =
    bus.lastTicketSyncSecAgo !== null && bus.lastTicketSyncSecAgo < 3600
      ? `${bus.lastTicketSyncSecAgo}s ago`
      : bus.lastSyncTimestamp !== null
        ? formatClockTime(bus.lastSyncTimestamp)
        : bus.lastUpdated
          ? formatClockTime(bus.lastUpdated)
          : null;

  return (
    <button
      type="button"
      onClick={() => onSelect(bus.vehicleNo)}
      className={`group w-full text-left rounded-xl px-3.5 py-2.5 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A1A1A] ${
        isSelected
          ? 'bg-[#F4F6F8] ring-1.5 ring-[#1A1A1A]'
          : 'bg-[#F4F6F8]/70 hover:bg-[#F4F6F8] border border-[#1A1A1A]/6'
      }`}
    >
      {/* Row 1: Vehicle No, Service Type & ETA */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-baseline gap-1.5 truncate">
          <span className="font-mono text-[13.5px] font-semibold tracking-tight text-[#1A1A1A] tabular-nums shrink-0">
            {bus.vehicleNo}
          </span>
          <span className="truncate text-xs text-[#55595C]">{bus.serviceType}</span>
          {bus.oprsNo && (
            <span className="hidden sm:inline font-mono text-[11px] text-[#55595C]/80 tabular-nums shrink-0">
              · {bus.oprsNo}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span className="font-mono text-xs font-semibold text-[#1A1A1A] tabular-nums">
            {bus.etaMinutes !== null ? `${bus.etaMinutes} min` : `${bus.speedKmph} km/h`}
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-[#55595C] transition-transform duration-150 group-hover:translate-x-0.5" />
        </div>
      </div>

      {/* Row 2: Live Occupancy / No ePOS Tracking Badge + Progress Bar */}
      <div className="mt-1.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          {hasSeats && occPct !== null && filledSeats !== null && vacantSeats !== null && tone ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${tone.badgeClass}`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full shrink-0"
                style={{ backgroundColor: tone.dotHex }}
                aria-hidden="true"
              />
              {occPct}% Full · {filledSeats} Filled / {vacantSeats} Vacant
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[#4A6B85]/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#33516B] tabular-nums">
              <span
                className="h-1.5 w-1.5 rounded-full shrink-0 bg-[#4A6B85]"
                aria-hidden="true"
              />
              No ePOS Tracking · {bus.speedKmph} km/h
            </span>
          )}

          {hasSeats && (
            <span className="font-mono text-[10.5px] text-[#55595C] tabular-nums shrink-0">
              {bus.speedKmph} km/h
            </span>
          )}
        </div>

        {/* Occupancy Progress Bar */}
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-[#1A1A1A]/10"
          role="progressbar"
          aria-valuenow={occPct ?? 0}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={
            hasSeats && occPct !== null && filledSeats !== null && vacantSeats !== null
              ? `${occPct}% full, ${filledSeats} filled, ${vacantSeats} vacant`
              : `No ePOS tracking, moving at ${bus.speedKmph} km/h`
          }
        >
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

      {/* Row 3: Compact Metadata Line */}
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#55595C]">
        <div className="flex items-center gap-1.5 min-w-0 truncate">
          {bus.nextStop && (
            <span className="truncate">
              Next: <span className="font-medium text-[#1A1A1A]">{bus.nextStop}</span>
            </span>
          )}
          {bus.depotName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{bus.depotName}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10.5px] tabular-nums">
          {bus.distanceRemainingKm !== null && <span>{bus.distanceRemainingKm} km</span>}
          {bus.distanceRemainingKm !== null && syncLabel && <span aria-hidden="true">·</span>}
          {syncLabel && <span>{syncLabel}</span>}
        </div>
      </div>
    </button>
  );
}
