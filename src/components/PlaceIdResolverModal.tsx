import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FileJson,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type { StationInfo } from '../types/tracking';
import {
  type BulkPlaceMatchResult,
  type RawPlaceEntry,
  matchPlacesJsonToStations,
} from '../utils/placeMatcher';
import { fetchRemotePlaces } from '../utils/liveData';

interface PlaceIdResolverModalProps {
  isOpen: boolean;
  onClose: () => void;
  originId: string;
  destId: string;
  originStation: StationInfo | null;
  destStation: StationInfo | null;
  stations: StationInfo[];
  placesCatalog?: RawPlaceEntry[];
  idOverrides: Record<string, string>;
  onSaveSinglePair: (
    updates: Record<string, string>,
    nextOriginId: string,
    nextDestId: string
  ) => void;
  onResetOverride: (defaultStationId: string, role: 'origin' | 'dest') => void;
  onApplyBulkOverrides: (
    updates: Record<string, string>,
    nextOriginId?: string,
    nextDestId?: string
  ) => void;
  onAutoResolvePlaces?: (entries: RawPlaceEntry[]) => void;
}

interface LookupResult {
  id: string;
  name: string;
  source: string;
}

type ResolverTab = 'lookup' | 'bulk';
const STOP_ID_REGEX = /^[A-Za-z0-9_-]{1,24}$/;

export function PlaceIdResolverModal({
  isOpen,
  onClose,
  originId,
  destId,
  originStation,
  destStation,
  stations,
  placesCatalog = [],
  idOverrides,
  onSaveSinglePair,
  onResetOverride,
  onApplyBulkOverrides,
  onAutoResolvePlaces,
}: PlaceIdResolverModalProps) {
  const [activeTab, setActiveTab] = useState<ResolverTab>('lookup');

  // Tab 1: Current corridor Place IDs + Live Lookup
  const [editOriginId, setEditOriginId] = useState(originId);
  const [editDestId, setEditDestId] = useState(destId);
  const [pairError, setPairError] = useState<string | null>(null);

  const [lookupQuery, setLookupQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [lookupResults, setLookupResults] = useState<LookupResult[]>([]);
  const [lookupMessage, setLookupMessage] = useState<string | null>(null);

  // Tab 2: Bulk Paste/Upload DevTools `places` JSON
  const [rawPlacesJson, setRawPlacesJson] = useState('');
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkPreview, setBulkPreview] = useState<BulkPlaceMatchResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setEditOriginId(originId);
    setEditDestId(destId);
    setPairError(null);
    setLookupMessage(null);
    setLookupResults([]);
    setBulkError(null);
  }, [isOpen, originId, destId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const verifiedCount = useMemo(
    () => stations.filter((s) => s.verified).length,
    [stations]
  );

  if (!isOpen) return null;

  const runLiveLookup = async (queryText: string) => {
    const cleanQ = queryText.trim();
    if (cleanQ.length < 2) {
      setLookupMessage('Type at least 2 letters of a town name to search.');
      return;
    }

    setLookupQuery(cleanQ);
    setIsSearching(true);
    setLookupMessage(null);

    try {
      // 1. Instant local search across all 11,156 official APSRTC stops loaded from smartbus_places_v1
      if (placesCatalog.length > 0) {
        const lowerQ = cleanQ.toLowerCase();
        const catalogHits = placesCatalog
          .filter(
            (p) =>
              p.name.toLowerCase().includes(lowerQ) || p.id.toLowerCase().includes(lowerQ)
          )
          .sort((a, b) => {
            const aExact = a.name.toLowerCase() === lowerQ ? 1 : 0;
            const bExact = b.name.toLowerCase() === lowerQ ? 1 : 0;
            if (aExact !== bExact) return bExact - aExact;
            const aShort = a.id.length <= 5 ? 1 : 0;
            const bShort = b.id.length <= 5 ? 1 : 0;
            if (aShort !== bShort) return bShort - aShort;
            return a.name.length - b.name.length;
          })
          .slice(0, 30);

        if (catalogHits.length > 0) {
          onAutoResolvePlaces?.(catalogHits);
          setLookupResults(
            catalogHits.map((e) => ({
              id: e.id,
              name: e.name,
              source: 'Official 11,156-Stop Catalog',
            }))
          );
          setLookupMessage(
            `Found ${catalogHits.length} official APSRTC stop${catalogHits.length === 1 ? '' : 's'} for “${cleanQ}”.`
          );
          return;
        }
      }

      // 2. Query SmartBus Connect Worker /api/v1/places?q= directly in browser
      const directEntries = await fetchRemotePlaces(cleanQ);
      if (directEntries.length > 0) {
        onAutoResolvePlaces?.(directEntries);
        setLookupResults(
          directEntries.map((e) => ({
            id: e.id,
            name: e.name,
            source: 'SmartBus Connect API',
          }))
        );
        setLookupMessage(`Found ${directEntries.length} live APSRTC place${directEntries.length === 1 ? '' : 's'} for “${cleanQ}”.`);
        return;
      }

      // 3. Fallback to local Express /api/v1/places/search when running full-stack server
      const params = new URLSearchParams({ q: cleanQ });
      const res = await fetch(`/api/v1/places/search?${params.toString()}`);
      if (!res.ok) {
        throw new Error('No live matches returned.');
      }
      const data = await res.json();
      const serverResults: LookupResult[] = Array.isArray(data.results) ? data.results : [];
      if (serverResults.length > 0) {
        onAutoResolvePlaces?.(serverResults.map((r) => ({ id: r.id, name: r.name })));
      }
      setLookupResults(serverResults);
      setLookupMessage(
        data.message ||
          'No matching stops found. Use "Bulk Import Places JSON" to paste a custom JSON list.'
      );
    } catch {
      setLookupResults([]);
      setLookupMessage(
        'No live place matches returned right now. Switch to "Bulk Import Places JSON" to paste a JSON array/map of { name, id }.'
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleSavePair = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOrigin = editOriginId.trim();
    const cleanDest = editDestId.trim();

    if (!STOP_ID_REGEX.test(cleanOrigin) || !STOP_ID_REGEX.test(cleanDest)) {
      setPairError('Enter valid alphanumeric Place IDs (1–24 chars).');
      return;
    }
    if (cleanOrigin === cleanDest) {
      setPairError('Origin and destination Place IDs must differ.');
      return;
    }

    const updates: Record<string, string> = {};
    if (originStation && cleanOrigin !== originStation.defaultId) {
      updates[originStation.defaultId] = cleanOrigin;
    }
    if (destStation && cleanDest !== destStation.defaultId) {
      updates[destStation.defaultId] = cleanDest;
    }

    setPairError(null);
    onSaveSinglePair(updates, cleanOrigin, cleanDest);
    onClose();
  };

  const handleBulkFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setBulkError('File exceeds 5 MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setRawPlacesJson(text);
      setUploadedName(file.name);
      setBulkError(null);
      try {
        const parsed = JSON.parse(text);
        setBulkPreview(matchPlacesJsonToStations(parsed, stations));
      } catch {
        setBulkPreview(null);
        setBulkError('Selected file is not valid JSON.');
      }
    };
    reader.readAsText(file);
  };

  const handleAnalyzeBulkJson = () => {
    const trimmed = rawPlacesJson.trim();
    if (!trimmed) {
      setBulkError('Paste the places JSON response from DevTools first.');
      setBulkPreview(null);
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      const preview = matchPlacesJsonToStations(parsed, stations);
      setBulkPreview(preview);
      if (preview.totalParsedPlaces === 0) {
        setBulkError('Valid JSON, but no { id, name } place entries were detected.');
      } else if (preview.matches.length === 0) {
        setBulkError(
          `Parsed ${preview.totalParsedPlaces} places, but none matched the 50 Andhra Pradesh town names.`
        );
      } else {
        setBulkError(null);
      }
    } catch {
      setBulkPreview(null);
      setBulkError('Invalid JSON syntax. Copy the full JSON array or object from DevTools.');
    }
  };

  const handleApplyAllMatches = () => {
    if (!bulkPreview || bulkPreview.matches.length === 0) return;

    const updates: Record<string, string> = {};
    for (const m of bulkPreview.matches) {
      updates[m.defaultStationId] = m.matchedId;
    }

    const nextOrigin =
      originStation && updates[originStation.defaultId]
        ? updates[originStation.defaultId]
        : undefined;
    const nextDest =
      destStation && updates[destStation.defaultId]
        ? updates[destStation.defaultId]
        : undefined;

    onApplyBulkOverrides(updates, nextOrigin, nextDest);
    onClose();
  };

  const hasOriginOverride = Boolean(originStation && idOverrides[originStation.defaultId]);
  const hasDestOverride = Boolean(destStation && idOverrides[destStation.defaultId]);

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end justify-center bg-[#1A1A1A]/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="place-id-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-[#1A1A1A]/12 bg-[#F9F8F6] text-[#1A1A1A] shadow-xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#1A1A1A]/10 px-5 py-4">
          <div className="min-w-0">
            <h2
              id="place-id-modal-title"
              className="text-base font-bold tracking-tight text-[#1A1A1A]"
            >
              APSRTC Place ID Resolver
            </h2>
            <p className="mt-0.5 text-xs text-[#55595C]">
              <span className="font-mono font-semibold text-[#708271] tabular-nums">
                {verifiedCount} / {stations.length}
              </span>{' '}
              featured hubs verified
              {placesCatalog.length > 0
                ? ` · ${placesCatalog.length.toLocaleString()} official APSRTC stops cached`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Place ID Resolver"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#1A1A1A] transition-colors hover:bg-[#F4F6F8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#F4F6F8] p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'lookup'}
              onClick={() => setActiveTab('lookup')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'lookup'
                  ? 'bg-[#F9F8F6] text-[#1A1A1A] shadow-xs'
                  : 'text-[#55595C] hover:text-[#1A1A1A]'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              Lookup Real RTC Place ID
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'bulk'}
              onClick={() => setActiveTab('bulk')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'bulk'
                  ? 'bg-[#F9F8F6] text-[#1A1A1A] shadow-xs'
                  : 'text-[#55595C] hover:text-[#1A1A1A]'
              }`}
            >
              <FileJson className="h-3.5 w-3.5" />
              Bulk Import Places JSON
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {activeTab === 'lookup' ? (
            <>
              {/* Direct Corridor Place ID Editor */}
              <form onSubmit={handleSavePair} className="space-y-3 rounded-2xl bg-[#F4F6F8] p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="text-xs font-semibold text-[#1A1A1A] truncate">
                        {originStation ? originStation.shortName : 'Origin'} Place ID
                      </label>
                      {originStation?.verified ? (
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#708271] shrink-0">
                          <Check className="h-3 w-3" />
                          Verified
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#C85A32] shrink-0">Unverified</span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={editOriginId}
                      onChange={(e) => {
                        setEditOriginId(e.target.value);
                        setPairError(null);
                      }}
                      className="h-10 w-full rounded-xl border border-[#1A1A1A]/15 bg-[#F9F8F6] px-3 font-mono text-xs text-[#1A1A1A] focus:border-[#1A1A1A] focus:outline-none"
                    />
                    {hasOriginOverride && originStation && (
                      <button
                        type="button"
                        onClick={() => onResetOverride(originStation.defaultId, 'origin')}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#55595C] hover:text-[#1A1A1A]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset to {originStation.defaultId}
                      </button>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="text-xs font-semibold text-[#1A1A1A] truncate">
                        {destStation ? destStation.shortName : 'Destination'} Place ID
                      </label>
                      {destStation?.verified ? (
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#708271] shrink-0">
                          <Check className="h-3 w-3" />
                          Verified
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#C85A32] shrink-0">Unverified</span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={editDestId}
                      onChange={(e) => {
                        setEditDestId(e.target.value);
                        setPairError(null);
                      }}
                      className="h-10 w-full rounded-xl border border-[#1A1A1A]/15 bg-[#F9F8F6] px-3 font-mono text-xs text-[#1A1A1A] focus:border-[#1A1A1A] focus:outline-none"
                    />
                    {hasDestOverride && destStation && (
                      <button
                        type="button"
                        onClick={() => onResetOverride(destStation.defaultId, 'dest')}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#55595C] hover:text-[#1A1A1A]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset to {destStation.defaultId}
                      </button>
                    )}
                  </div>
                </div>

                {pairError && (
                  <p className="text-xs font-medium text-[#C85A32]" role="alert">
                    {pairError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[#55595C]">
                    Saved per town in localStorage
                  </span>
                  <button
                    type="submit"
                    className="inline-flex h-10 items-center justify-center rounded-xl bg-[#1A1A1A] px-4 text-xs font-semibold text-[#F9F8F6] hover:bg-[#1A1A1A]/90 whitespace-nowrap"
                  >
                    Save &amp; Reload Route
                  </button>
                </div>
              </form>

              {/* Live Lookup Helper (queries myapsrtc.in / apsrtclivetrack.com / custom proxy) */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-xs font-bold text-[#1A1A1A]">
                    Lookup Real RTC Place ID
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[#55595C]">
                    Queries SmartBus Connect{' '}
                    <span className="font-mono text-[#1A1A1A]">/api/v1/places?q=</span> live, or switch to{' '}
                    <button
                      type="button"
                      onClick={() => setActiveTab('bulk')}
                      className="font-semibold text-[#1A1A1A] underline underline-offset-2"
                    >
                      Bulk Import Places JSON
                    </button>{' '}
                    to update all 50 Andhra Pradesh stations at once.
                  </p>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={lookupQuery}
                    onChange={(e) => setLookupQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        runLiveLookup(lookupQuery);
                      }
                    }}
                    placeholder="Search town (e.g. Vijayawada, Piduguralla, Ongole)…"
                    className="h-10 flex-1 rounded-xl border border-[#1A1A1A]/15 bg-[#F9F8F6] px-3 text-xs text-[#1A1A1A] focus:border-[#1A1A1A] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isSearching}
                    onClick={() => runLiveLookup(lookupQuery)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#1A1A1A] px-4 text-xs font-semibold text-[#F9F8F6] hover:bg-[#1A1A1A]/90 disabled:opacity-60 whitespace-nowrap"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {isSearching ? 'Searching…' : 'Lookup'}
                  </button>
                </div>

                {/* Quick 1-tap lookup triggers for active origin/dest */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {originStation && (
                    <button
                      type="button"
                      onClick={() => runLiveLookup(originStation.shortName)}
                      className="rounded-lg bg-[#F4F6F8] px-2.5 py-1.5 text-[11px] font-medium text-[#1A1A1A] hover:bg-[#1A1A1A]/8"
                    >
                      Lookup &ldquo;{originStation.shortName}&rdquo;
                    </button>
                  )}
                  {destStation && (
                    <button
                      type="button"
                      onClick={() => runLiveLookup(destStation.shortName)}
                      className="rounded-lg bg-[#F4F6F8] px-2.5 py-1.5 text-[11px] font-medium text-[#1A1A1A] hover:bg-[#1A1A1A]/8"
                    >
                      Lookup &ldquo;{destStation.shortName}&rdquo;
                    </button>
                  )}
                </div>

                {lookupMessage && (
                  <p className="rounded-xl bg-[#F4F6F8] px-3 py-2.5 text-xs text-[#55595C]">
                    {lookupMessage}
                  </p>
                )}

                {lookupResults.length > 0 && (
                  <div className="divide-y divide-[#1A1A1A]/8 rounded-xl border border-[#1A1A1A]/10 bg-[#F9F8F6] max-h-48 overflow-y-auto">
                    {lookupResults.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#1A1A1A] truncate">
                            {item.name}
                          </div>
                          <div className="font-mono text-[11px] text-[#55595C]">
                            ID: {item.id} · {item.source}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setEditOriginId(item.id)}
                            className="h-8 rounded-lg bg-[#F4F6F8] px-2.5 text-[11px] font-semibold text-[#1A1A1A] hover:bg-[#1A1A1A]/10"
                          >
                            Set From
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditDestId(item.id)}
                            className="h-8 rounded-lg bg-[#F4F6F8] px-2.5 text-[11px] font-semibold text-[#1A1A1A] hover:bg-[#1A1A1A]/10"
                          >
                            Set To
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Tab 2: Paste / Upload DevTools places JSON to auto-populate all 50 AP towns */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F4F6F8] px-3.5 py-2.5">
                <div className="text-xs text-[#55595C]">
                  Paste the <span className="font-mono text-[#1A1A1A]">places</span> JSON array/object copied once from DevTools Network tab to auto-resolve real APSRTC Place IDs for all 50 towns.
                </div>
                <div className="shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleBulkFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#F9F8F6] border border-[#1A1A1A]/15 px-3 text-xs font-semibold text-[#1A1A1A] hover:bg-[#1A1A1A]/5 whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {uploadedName || 'Upload .json'}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="bulk-places-json"
                  className="block text-xs font-semibold text-[#1A1A1A]"
                >
                  DevTools places JSON
                </label>
                <textarea
                  id="bulk-places-json"
                  rows={6}
                  value={rawPlacesJson}
                  onChange={(e) => {
                    setRawPlacesJson(e.target.value);
                    setBulkError(null);
                  }}
                  placeholder={'[\n  { "id": "14701", "name": "GUNTUR" },\n  { "id": "4851", "name": "TENALI" },\n  { "id": "13864", "name": "VIJAYAWADA" },\n  { "id": "5201", "name": "PIDUGURALLA" }\n]'}
                  className="mt-1.5 w-full rounded-xl border border-[#1A1A1A]/15 bg-[#F9F8F6] p-3 font-mono text-xs text-[#1A1A1A] placeholder:text-[#55595C]/55 focus:border-[#1A1A1A] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleAnalyzeBulkJson}
                  className="inline-flex h-10 items-center rounded-xl border border-[#1A1A1A]/20 bg-[#F9F8F6] px-4 text-xs font-semibold text-[#1A1A1A] hover:bg-[#F4F6F8] whitespace-nowrap"
                >
                  Match Against 50 AP Hubs
                </button>

                {bulkPreview && bulkPreview.matches.length > 0 && (
                  <button
                    type="button"
                    onClick={handleApplyAllMatches}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#1A1A1A] px-4 text-xs font-semibold text-[#F9F8F6] hover:bg-[#1A1A1A]/90 whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Apply {bulkPreview.matches.length} Matched IDs
                  </button>
                )}
              </div>

              {bulkError && (
                <p className="text-xs font-medium text-[#C85A32]" role="alert">
                  {bulkError}
                </p>
              )}

              {bulkPreview && bulkPreview.matches.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#708271]">
                    Matched {bulkPreview.matches.length} of {stations.length} Andhra Pradesh hubs (from {bulkPreview.totalParsedPlaces} parsed places):
                  </div>
                  <div className="max-h-48 overflow-y-auto divide-y divide-[#1A1A1A]/8 rounded-xl border border-[#1A1A1A]/10 bg-[#F4F6F8]">
                    {bulkPreview.matches.map((m) => (
                      <div
                        key={m.defaultStationId}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-[#1A1A1A]">{m.stationName}</span>
                          <span className="ml-1.5 text-[11px] text-[#55595C]">
                            ({m.matchedPlaceName})
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums">
                          {m.alreadySame ? (
                            <span className="text-[#708271] font-semibold">{m.matchedId} ✓</span>
                          ) : (
                            <>
                              <span className="text-[#55595C] line-through mr-1.5">
                                {m.currentId}
                              </span>
                              <span className="font-semibold text-[#1A1A1A]">{m.matchedId}</span>
                            </>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
