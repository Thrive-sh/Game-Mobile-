import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { MapPin, Search, X } from 'lucide-react';
import { LatLngPoint } from '../data/worldStages';

export interface SelectedPlaceResult {
  name: string;
  address: string;
  location: LatLngPoint;
}

interface PlaceSearchInputProps {
  label: string;
  placeholder: string;
  selectedName: string;
  onSelect: (place: SelectedPlaceResult) => void;
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QuotaExceeded')
  );
}

export const PlaceSearchInput: React.FC<PlaceSearchInputProps> = ({
  label,
  placeholder,
  selectedName,
  onSelect,
}) => {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState(selectedName);
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const skipNextFetchRef = useRef(false);

  useEffect(() => {
    skipNextFetchRef.current = true;
    setQuery(selectedName);
    setSuggestions([]);
    setIsOpen(false);
  }, [selectedName]);

  useEffect(() => {
    if (!placesLib) return;
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions ?? []);
          setIsOpen(true);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setError('Gagal mencari lokasi.');
          console.error('Autocomplete request failed:', err);
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, query, retryCount]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const pred = suggestion.placePrediction;
      const place = pred.toPlace();

      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });

        if (place.location) {
          const lat =
            typeof place.location.lat === 'function'
              ? place.location.lat()
              : (place.location as unknown as { lat: number }).lat;
          const lng =
            typeof place.location.lng === 'function'
              ? place.location.lng()
              : (place.location as unknown as { lng: number }).lng;

          const name = place.displayName || pred.text.text;
          skipNextFetchRef.current = true;
          setQuery(name);
          setSuggestions([]);
          setIsOpen(false);
          sessionTokenRef.current = null;
          lastFetchedKeyRef.current = null;
          onSelect({
            name,
            address: place.formattedAddress || name,
            location: { lat, lng },
          });
        }
      } catch (err: unknown) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setError('Gagal mengambil detail lokasi.');
        console.error('Place detail fetch halted:', err);
      }
    },
    [placesLib, onSelect]
  );

  return (
    <div className="relative">
      <label className="block text-xs font-medium text-slate-400 mb-1.5">{label}</label>
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            skipNextFetchRef.current = false;
            setQuery(e.target.value);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setIsOpen(true);
          }}
          placeholder={placeholder}
          className="w-full bg-[#0B0F17] border border-white/15 rounded-lg pl-9 pr-8 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              skipNextFetchRef.current = false;
              setQuery('');
              setSuggestions([]);
              setIsOpen(false);
            }}
            className="absolute right-2.5 text-slate-400 hover:text-slate-200 p-0.5"
            aria-label="Hapus pencarian"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {isLoading && (
        <div className="mt-1 text-xs text-slate-400">Mencari kota atau rute...</div>
      )}

      {error && (
        <div className="mt-1 flex items-center justify-between text-xs text-rose-400">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              lastFetchedKeyRef.current = null;
              setError(null);
              setRetryCount((c) => c + 1);
            }}
            className="underline hover:text-rose-300"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {isOpen && suggestions.length > 0 && (
        <ul className="absolute z-40 mt-1 w-full max-h-52 overflow-y-auto tour-scroll bg-[#141B26] border border-white/15 rounded-lg shadow-xl divide-y divide-white/5">
          {suggestions.map((s) => {
            const pred = s.placePrediction;
            if (!pred) return null;
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => void handleSelectSuggestion(s)}
                  className="w-full text-left px-3 py-2.5 text-xs text-slate-200 hover:bg-white/10 flex items-start gap-2 transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span className="truncate">{pred.text.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
