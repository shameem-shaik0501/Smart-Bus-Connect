import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  Check,
  Clock,
  Link2,
  Loader2,
  Pencil,
  Search,
  Star,
} from 'lucide-react';
import type { SavedCorridorItem, SelectedStop, StationInfo } from '../types/tracking';
import type { RawPlaceEntry } from '../utils/placeMatcher';
import { fetchRemotePlaces } from '../utils/liveData';

interface CorridorSelectorProps {
  origin: SelectedStop;
  destination: SelectedStop;
  originStation: StationInfo | null;
  destStation: StationInfo | null;
  stations: StationInfo[];
  placesCatalog: RawPlaceEntry[];
  isLoadingCatalog: boolean;
  quickCorridors: SavedCorridorItem[];
  favoriteCorridors: SavedCorridorItem[];
  recentCorridors: SavedCorridorItem[];
  isCurrentFavorite: boolean;
  onSelectOrigin: (stop: SelectedStop) => void;
  onSelectDestination: (stop: SelectedStop) => void;
  onChangeCorridorById: (newOriginId: string, newDestId: string) => void;
  onSwapStops: () => void;
  onToggleFavorite: () => void;
  onOpenPlaceIdModal: () => void;
  onAutoResolvePlaces: (entries: RawPlaceEntry[]) => void;
  onCopyShareLink: () => void;
  copied: boolean;
}

interface ComboboxOption {
  key: string;
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  subtitle: string;
  isPrimaryHub: boolean;
  verified: boolean;
}

interface IndexedCatalogPlace {
  entry: RawPlaceEntry;
  lowerName: string;
  lowerId: string;
  isPrimaryHub: boolean;
}

interface HubComboboxProps {
  label: string;
  dotVariant: 'origin' | 'dest';
  selectedStop: SelectedStop;
  stations: StationInfo[];
  indexedCatalog: IndexedCatalogPlace[];
  isLoadingCatalog: boolean;
  disabledId: string;
  onSelectStop: (stop: SelectedStop) => void;
  onAutoResolvePlaces: (entries: RawPlaceEntry[]) => void;
}

const MAX_DROPDOWN_RESULTS = 60;

function HubCombobox({
  label,
  dotVariant,
  selectedStop,
  stations,
  indexedCatalog,
  isLoadingCatalog,
  disabledId,
  onSelectStop,
  onAutoResolvePlaces,
}: HubComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [remoteResults, setRemoteResults] = useState<RawPlaceEntry[]>([]);
  const [isSearchingRemote, setIsSearchingRemote] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onAutoResolveRef = useRef(onAutoResolvePlaces);
  onAutoResolveRef.current = onAutoResolvePlaces;

  const displayLabel = `${selectedStop.name} (${selectedStop.id})`;

  // Reset open/query cleanly whenever the bound stop changes (e.g. Swap button click)
  useEffect(() => {
    setIsOpen(false);
    setQuery('');
  }, [selectedStop.id, selectedStop.name]);

  // If the full 11,156-stop catalog is still loading or empty, fall back to live /api/v1/places?q= while typing
  useEffect(() => {
    const trimmed = query.trim();
    if (!isOpen || trimmed.length < 2 || indexedCatalog.length >= 100) {
      setRemoteResults([]);
      setIsSearchingRemote(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearchingRemote(true);
      try {
        const entries = await fetchRemotePlaces(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setRemoteResults(entries);
          if (entries.length > 0) {
            onAutoResolveRef.current(entries);
          }
        }
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setRemoteResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearchingRemote(false);
        }
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, isOpen, indexedCatalog.length]);

  const { options: matches, totalMatchCount } = useMemo(() => {
    const q = query.trim().toLowerCase();

    // Empty search: show all 50 curated Andhra Pradesh hubs instantaneously
    if (!q) {
      return {
        options: stations.map((st) => ({
          key: `hub-${st.defaultId}-${st.id}`,
          id: st.id,
          name: st.name,
          lat: st.coords[0],
          lng: st.coords[1],
          subtitle: `Primary Hub · ${st.district}`,
          isPrimaryHub: true,
          verified: st.verified,
        })),
        totalMatchCount: stations.length,
      };
    }

    const seenIds = new Set<string>();
    const options: ComboboxOption[] = [];

    // 1. Featured 50 Andhra Pradesh primary hubs first (deduplicated strictly by ID so users can pick any exact stage)
    for (const st of stations) {
      if (
        st.name.toLowerCase().includes(q) ||
        st.shortName.toLowerCase().includes(q) ||
        st.district.toLowerCase().includes(q) ||
        st.region.toLowerCase().includes(q) ||
        st.id.toLowerCase().includes(q) ||
        st.defaultId.toLowerCase().includes(q) ||
        Boolean(st.aliases?.some((a) => a.toLowerCase().includes(q)))
      ) {
        if (seenIds.has(st.id)) continue;
        seenIds.add(st.id);
        options.push({
          key: `hub-${st.defaultId}-${st.id}`,
          id: st.id,
          name: st.name,
          lat: st.coords[0],
          lng: st.coords[1],
          subtitle: `Primary Hub · ${st.district}`,
          isPrimaryHub: true,
          verified: st.verified,
        });
      }
    }

    // 2. Live query fallback entries (primary hubs first, all distinct stop IDs selectable)
    const sortedRemotes = [...remoteResults].sort((a, b) => {
      const aPrimary = a.isPrimaryHub ?? a.id.length <= 6 ? 1 : 0;
      const bPrimary = b.isPrimaryHub ?? b.id.length <= 6 ? 1 : 0;
      if (aPrimary !== bPrimary) return bPrimary - aPrimary;
      return a.id.length - b.id.length;
    });
    for (const remote of sortedRemotes) {
      if (seenIds.has(remote.id)) continue;
      seenIds.add(remote.id);
      const isPrimary = remote.isPrimaryHub ?? remote.id.length <= 6;
      options.push({
        key: `remote-${remote.id}`,
        id: remote.id,
        name: remote.name,
        lat: remote.lat ?? null,
        lng: remote.lng ?? null,
        subtitle: isPrimary ? 'Primary Hub' : 'Intermediate Stage',
        isPrimaryHub: isPrimary,
        verified: true,
      });
    }

    // 3. Fast ranked scan across all 11,156 APSRTC stops from smartbus_places_statewide_v1
    // Keep ALL distinct stop IDs (including stages sharing the same name), ordering isPrimaryHub === true first
    const exactOrPrefix: IndexedCatalogPlace[] = [];
    const wordOrSubstring: IndexedCatalogPlace[] = [];

    for (let i = 0; i < indexedCatalog.length; i += 1) {
      const item = indexedCatalog[i];
      if (seenIds.has(item.entry.id)) continue;

      if (item.lowerId === q || item.lowerName === q || item.lowerName.startsWith(q)) {
        exactOrPrefix.push(item);
      } else if (item.lowerName.includes(q) || item.lowerId.startsWith(q)) {
        wordOrSubstring.push(item);
      }
    }

    const sortByRelevance = (a: IndexedCatalogPlace, b: IndexedCatalogPlace) => {
      const aExact = a.lowerName === q || a.lowerId === q ? 1 : 0;
      const bExact = b.lowerName === q || b.lowerId === q ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      if (a.isPrimaryHub !== b.isPrimaryHub) return Number(b.isPrimaryHub) - Number(a.isPrimaryHub);
      if (a.entry.id.length !== b.entry.id.length) {
        return a.entry.id.length - b.entry.id.length;
      }
      return a.entry.name.length - b.entry.name.length;
    };

    exactOrPrefix.sort(sortByRelevance);
    wordOrSubstring.sort(sortByRelevance);

    const orderedCandidates = [...exactOrPrefix, ...wordOrSubstring];
    const remainingSlots = Math.max(0, MAX_DROPDOWN_RESULTS - options.length);
    const visibleCatalog = orderedCandidates.slice(0, remainingSlots);

    for (const item of visibleCatalog) {
      seenIds.add(item.entry.id);
      const kindLabel = item.isPrimaryHub ? 'Primary Hub' : 'Stage';
      options.push({
        key: `cat-${item.entry.id}`,
        id: item.entry.id,
        name: item.entry.name,
        lat: item.entry.lat ?? null,
        lng: item.entry.lng ?? null,
        subtitle:
          item.entry.lat !== undefined && item.entry.lng !== undefined
            ? `${kindLabel} · ${item.entry.lat.toFixed(2)}, ${item.entry.lng.toFixed(2)}`
            : kindLabel,
        isPrimaryHub: item.isPrimaryHub,
        verified: true,
      });
    }

    return {
      options,
      totalMatchCount: options.length + Math.max(0, orderedCandidates.length - visibleCatalog.length),
    };
  }, [stations, indexedCatalog, remoteResults, query]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  const commitOption = (opt: ComboboxOption) => {
    setIsOpen(false);
    setQuery('');
    onSelectStop({
      id: opt.id,
      name: opt.name,
      lat: opt.lat,
      lng: opt.lng,
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) => Math.min(matches.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = matches[highlightIdx];
      if (target && target.id !== disabledId) {
        commitOption(target);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setQuery('');
      inputRef.current?.blur();
    }
  };

  const catalogCountLabel =
    indexedCatalog.length > 0 ? indexedCatalog.length.toLocaleString() : '50+';

  return (
    <div ref={wrapperRef} className="relative">
      <div className="flex items-center gap-2.5 rounded-xl bg-[#F9F8F6] px-3 py-2 border border-[#1A1A1A]/10 focus-within:border-[#1A1A1A]/50 transition-colors">
        <span
          aria-hidden="true"
          className={
            dotVariant === 'origin'
              ? 'h-2.5 w-2.5 shrink-0 rounded-full border-2 border-[#1A1A1A] bg-[#F9F8F6]'
              : 'h-2.5 w-2.5 shrink-0 rounded-full bg-[#708271]'
          }
        />
        <div className="min-w-0 flex-1">
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={isOpen}
            aria-label={label}
            value={isOpen ? query : displayLabel}
            placeholder={`Search ${catalogCountLabel} APSRTC stops or ID…`}
            onFocus={() => {
              setIsOpen(true);
              setQuery('');
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!isOpen) setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            className="w-full min-w-0 bg-transparent text-sm font-semibold text-[#1A1A1A] placeholder:font-normal placeholder:text-[#55595C]/70 focus:outline-none truncate"
          />
        </div>
        {isSearchingRemote || (isLoadingCatalog && isOpen) ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#708271]" aria-hidden="true" />
        ) : (
          <Search className="h-3.5 w-3.5 shrink-0 text-[#55595C]" aria-hidden="true" />
        )}
      </div>

      {isOpen && (
        <div
          role="listbox"
          aria-label={`${label} stations`}
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-[600] max-h-72 overflow-y-auto rounded-xl border border-[#1A1A1A]/15 bg-[#F9F8F6] p-1 shadow-lg"
        >
          <div className="flex items-center justify-between px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#55595C]">
            <span>
              {query.trim()
                ? `${totalMatchCount.toLocaleString()} matches${totalMatchCount > matches.length ? ` (top ${matches.length})` : ''}`
                : '50 Featured Hubs'}
            </span>
            <span className="font-mono normal-case font-medium text-[#708271] tabular-nums">
              {indexedCatalog.length > 0
                ? `${indexedCatalog.length.toLocaleString()} stops indexed`
                : isLoadingCatalog
                  ? 'Loading catalog…'
                  : '50 hubs'}
            </span>
          </div>

          {matches.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-[#55595C]">
              {isSearchingRemote
                ? `Searching live APSRTC places for “${query}”…`
                : `No APSRTC stop matches “${query}”`}
            </div>
          ) : (
            matches.map((opt, idx) => {
              const isSelected = opt.id === selectedStop.id;
              const isDisabled = opt.id === disabledId;
              const isHighlighted = idx === highlightIdx;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={isDisabled}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (!isDisabled) commitOption(opt);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    isDisabled
                      ? 'opacity-40 cursor-not-allowed'
                      : isHighlighted
                        ? 'bg-[#F4F6F8] text-[#1A1A1A]'
                        : 'hover:bg-[#F4F6F8]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-[#1A1A1A]">
                      {opt.name}
                    </div>
                    <div className="truncate text-[11px] text-[#55595C]">
                      {opt.subtitle}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {opt.isPrimaryHub && (
                      <span
                        title="Primary APSRTC Hub"
                        className="inline-flex items-center text-[#708271]"
                      >
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                    <span
                      className={`font-mono text-[11px] font-medium tabular-nums ${
                        opt.isPrimaryHub ? 'text-[#1A1A1A]' : 'text-[#55595C]'
                      }`}
                    >
                      #{opt.id}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export function CorridorSelector({
  origin,
  destination,
  originStation,
  destStation,
  stations,
  placesCatalog,
  isLoadingCatalog,
  quickCorridors,
  favoriteCorridors,
  recentCorridors,
  isCurrentFavorite,
  onSelectOrigin,
  onSelectDestination,
  onChangeCorridorById,
  onSwapStops,
  onToggleFavorite,
  onOpenPlaceIdModal,
  onAutoResolvePlaces,
  onCopyShareLink,
  copied,
}: CorridorSelectorProps) {
  // Pre-index all 11,156 stops once when catalog loads for <3ms instant keystroke filtering
  const indexedCatalog: IndexedCatalogPlace[] = useMemo(
    () =>
      placesCatalog.map((entry) => ({
        entry,
        lowerName: entry.name.toLowerCase(),
        lowerId: entry.id.toLowerCase(),
        isPrimaryHub: entry.isPrimaryHub ?? entry.id.length <= 6,
      })),
    [placesCatalog]
  );

  const hasUnverifiedEndpoint =
    Boolean(originStation && !originStation.verified) ||
    Boolean(destStation && !destStation.verified);

  return (
    <div className="space-y-2.5">
      {/* Searchable 11,156-Stop APSRTC Hub Selector Card */}
      <div className="rounded-2xl bg-[#F4F6F8] p-3">
        <div className="flex items-center gap-2">
          <div className="flex-1 space-y-2 min-w-0">
            <HubCombobox
              label="From"
              dotVariant="origin"
              selectedStop={origin}
              stations={stations}
              indexedCatalog={indexedCatalog}
              isLoadingCatalog={isLoadingCatalog}
              disabledId={destination.id}
              onSelectStop={onSelectOrigin}
              onAutoResolvePlaces={onAutoResolvePlaces}
            />

            <HubCombobox
              label="To"
              dotVariant="dest"
              selectedStop={destination}
              stations={stations}
              indexedCatalog={indexedCatalog}
              isLoadingCatalog={isLoadingCatalog}
              disabledId={origin.id}
              onSelectStop={onSelectDestination}
              onAutoResolvePlaces={onAutoResolvePlaces}
            />
          </div>

          <button
            type="button"
            onClick={onSwapStops}
            aria-label="Swap origin and destination"
            title="Swap Origin & Destination"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1A1A1A] text-[#F9F8F6] transition-transform duration-150 hover:bg-[#1A1A1A]/90 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A1A1A]"
          >
            <ArrowDownUp className="h-4 w-4" />
          </button>
        </div>

        {/* Route Path + Place ID Resolver + Favorite + Share */}
        <div className="mt-2.5 flex items-center justify-between gap-2 pt-2 border-t border-[#1A1A1A]/8">
          <span className="font-mono text-[11px] text-[#55595C] tabular-nums truncate">
            /tracking/{origin.id}/{destination.id}
          </span>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleFavorite}
              aria-label={isCurrentFavorite ? 'Remove from favorites' : 'Save route to favorites'}
              title={isCurrentFavorite ? 'Saved in Favorites' : 'Favorite Route'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#1A1A1A] transition-colors hover:bg-[#1A1A1A]/8"
            >
              <Star
                className={`h-3.5 w-3.5 ${
                  isCurrentFavorite ? 'fill-[#C85A32] text-[#C85A32]' : 'text-[#55595C]'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={onOpenPlaceIdModal}
              title={
                hasUnverifiedEndpoint
                  ? 'Lookup or bulk-import real APSRTC Place IDs'
                  : 'Edit or lookup APSRTC Place IDs'
              }
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[#1A1A1A]/85 transition-colors hover:bg-[#1A1A1A]/8 hover:text-[#1A1A1A] whitespace-nowrap"
            >
              <Pencil className="h-3 w-3" />
              <span>Place ID</span>
              {hasUnverifiedEndpoint && (
                <span
                  aria-label="Unverified Place ID"
                  className="h-1.5 w-1.5 rounded-full bg-[#C85A32]"
                />
              )}
            </button>

            <button
              type="button"
              onClick={onCopyShareLink}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#1A1A1A] transition-colors hover:bg-[#1A1A1A]/8 whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#708271]" />
                  <span className="text-[#708271]">Copied</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Share</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Quick-Switch, Favorites & Recent Corridors */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {favoriteCorridors.map((c) => {
          const active = c.originId === origin.id && c.destId === destination.id;
          return (
            <button
              key={`fav-${c.originId}-${c.destId}`}
              type="button"
              onClick={() => onChangeCorridorById(c.originId, c.destId)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#1A1A1A] text-[#F9F8F6]'
                  : 'bg-[#F4F6F8] text-[#1A1A1A] hover:bg-[#1A1A1A]/8'
              }`}
            >
              <Star className="h-3 w-3 fill-[#C85A32] text-[#C85A32]" />
              {c.label}
            </button>
          );
        })}

        {quickCorridors.map((c) => {
          const alreadyFav = favoriteCorridors.some(
            (f) => f.originId === c.originId && f.destId === c.destId
          );
          if (alreadyFav) return null;
          const active = c.originId === origin.id && c.destId === destination.id;
          return (
            <button
              key={`quick-${c.originId}-${c.destId}`}
              type="button"
              onClick={() => onChangeCorridorById(c.originId, c.destId)}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#1A1A1A] text-[#F9F8F6]'
                  : 'bg-[#F4F6F8] text-[#1A1A1A]/85 hover:bg-[#1A1A1A]/8 hover:text-[#1A1A1A]'
              }`}
            >
              {c.label}
            </button>
          );
        })}

        {recentCorridors
          .filter(
            (r) =>
              !favoriteCorridors.some((f) => f.originId === r.originId && f.destId === r.destId) &&
              !quickCorridors.some((q) => q.originId === r.originId && q.destId === r.destId)
          )
          .slice(0, 3)
          .map((c) => {
            const active = c.originId === origin.id && c.destId === destination.id;
            return (
              <button
                key={`recent-${c.originId}-${c.destId}`}
                type="button"
                onClick={() => onChangeCorridorById(c.originId, c.destId)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1A1A1A] text-[#F9F8F6]'
                    : 'bg-[#F4F6F8] text-[#55595C] hover:bg-[#1A1A1A]/8 hover:text-[#1A1A1A]'
                }`}
              >
                <Clock className="h-3 w-3" />
                {c.label}
              </button>
            );
          })}
      </div>
    </div>
  );
}
