import type { CrowdLevel } from '../types/tracking';

export interface CrowdMeta {
  label: string;
  shortLabel: string;
  textColor: string;
  barColor: string;
  markerFill: string;
  surfaceTint: string;
}

export function isAwaitingEposSync(
  hasEposSeats: boolean,
  isOnline = true,
  speedKmph = 0
): boolean {
  if (hasEposSeats) return false;
  return speedKmph > 0 || isOnline;
}

export function getOccupancyTone(occupancyPercent: number) {
  if (occupancyPercent > 85) {
    return {
      badgeClass: 'bg-[#C85A32]/12 text-[#C85A32]',
      textClass: 'text-[#C85A32]',
      barClass: 'bg-[#C85A32]',
      dotHex: '#C85A32',
    };
  }
  if (occupancyPercent >= 60) {
    return {
      badgeClass: 'bg-[#B47A1E]/14 text-[#8A5A0A]',
      textClass: 'text-[#8A5A0A]',
      barClass: 'bg-[#B47A1E]',
      dotHex: '#B47A1E',
    };
  }
  return {
    badgeClass: 'bg-[#708271]/14 text-[#4C5E4D]',
    textClass: 'text-[#708271]',
    barClass: 'bg-[#708271]',
    dotHex: '#708271',
  };
}

export function getCrowdMeta(
  level: CrowdLevel,
  hasEposSeats: boolean,
  isOnline = true,
  speedKmph = 0,
  occupancyPercent: number | null = null
): CrowdMeta {
  if (!hasEposSeats || level === 'OFFLINE') {
    if (speedKmph === 0 && !isOnline) {
      return {
        label: 'ePOS Offline',
        shortLabel: 'ePOS Offline',
        textColor: 'text-[#55595C]',
        barColor: 'bg-[#55595C]/45',
        markerFill: '#55595C',
        surfaceTint: 'bg-[#1A1A1A]/7',
      };
    }

    return {
      label: `No ePOS Tracking · ${speedKmph} km/h`,
      shortLabel: `No ePOS Tracking · ${speedKmph} km/h`,
      textColor: 'text-[#33516B]',
      barColor: 'bg-[#4A6B85]',
      markerFill: '#4A6B85',
      surfaceTint: 'bg-[#4A6B85]/12',
    };
  }

  if (level === 'FULL' || level === 'HIGH' || (occupancyPercent !== null && occupancyPercent > 85)) {
    return {
      label: level === 'FULL' ? 'Full · Standing Only' : 'High Crowd',
      shortLabel: level === 'FULL' ? 'Full' : 'Crowded',
      textColor: 'text-[#C85A32]',
      barColor: 'bg-[#C85A32]',
      markerFill: '#C85A32',
      surfaceTint: 'bg-[#C85A32]/12',
    };
  }

  if (level === 'MODERATE' || (occupancyPercent !== null && occupancyPercent >= 60)) {
    return {
      label: 'Moderate Load',
      shortLabel: 'Moderate',
      textColor: 'text-[#8A5A0A]',
      barColor: 'bg-[#B47A1E]',
      markerFill: '#B47A1E',
      surfaceTint: 'bg-[#B47A1E]/14',
    };
  }

  return {
    label: 'Seats Available',
    shortLabel: 'Low Crowd',
    textColor: 'text-[#708271]',
    barColor: 'bg-[#708271]',
    markerFill: '#708271',
    surfaceTint: 'bg-[#708271]/14',
  };
}

export function escapeHtml(input: string | number): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatClockTime(isoOrEpoch: string | number): string {
  const date = new Date(isoOrEpoch);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatBearingDirection(bearing: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const normalized = ((Math.round(bearing) % 360) + 360) % 360;
  const idx = Math.round(normalized / 45) % 8;
  return `${normalized}° ${dirs[idx]}`;
}
