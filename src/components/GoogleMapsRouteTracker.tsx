import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { LatLngPoint } from '../data/worldStages';

export interface ComputedRouteData {
  path: LatLngPoint[];
  curvatures: number[];
  distanceMeters: number;
  durationMillis: number;
}

interface GoogleMapsRouteTrackerProps {
  origin: LatLngPoint;
  destination: LatLngPoint;
  originName: string;
  destinationName: string;
  progress01: number;
  expanded: boolean;
  onRouteComputed: (data: ComputedRouteData) => void;
  onRouteUnavailable: (message: string) => void;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

const EARTH_RADIUS_M = 6371000;

function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLat = lat2 - lat1;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

function buildCumulativeDistances(path: LatLngPoint[]): { cumDist: number[]; totalMeters: number } {
  if (path.length === 0) return { cumDist: [], totalMeters: 0 };
  const cumDist = new Array<number>(path.length);
  cumDist[0] = 0;
  for (let i = 1; i < path.length; i++) {
    cumDist[i] = cumDist[i - 1] + haversineMeters(path[i - 1], path[i]);
  }
  return { cumDist, totalMeters: cumDist[path.length - 1] };
}

function computeBearingDeg(a: LatLngPoint, b: LatLngPoint): number {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

function samplePointAtDistance(
  path: LatLngPoint[],
  cumDist: number[],
  targetMeters: number
): { point: LatLngPoint; index: number; headingDeg: number } {
  if (path.length === 0) {
    return { point: { lat: 0, lng: 0 }, index: 0, headingDeg: 0 };
  }
  if (path.length === 1 || cumDist.length < 2) {
    return { point: path[0], index: 0, headingDeg: 0 };
  }
  const total = cumDist[cumDist.length - 1];
  if (total <= 0.01 || targetMeters <= 0) {
    return {
      point: path[0],
      index: 0,
      headingDeg: computeBearingDeg(path[0], path[1]),
    };
  }
  if (targetMeters >= total) {
    const last = path.length - 1;
    return {
      point: path[last],
      index: last - 1,
      headingDeg: computeBearingDeg(path[last - 1], path[last]),
    };
  }

  let lo = 0;
  let hi = cumDist.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cumDist[mid] <= targetMeters) lo = mid;
    else hi = mid;
  }

  const segLen = Math.max(0.001, cumDist[hi] - cumDist[lo]);
  const frac = Math.max(0, Math.min(1, (targetMeters - cumDist[lo]) / segLen));
  const point = {
    lat: path[lo].lat + (path[hi].lat - path[lo].lat) * frac,
    lng: path[lo].lng + (path[hi].lng - path[lo].lng) * frac,
  };
  const headingDeg = computeBearingDeg(path[lo], path[hi]);
  return { point, index: lo, headingDeg };
}

/**
 * Sample curvature uniformly by actual arc-length distance along the Google Maps route
 * so 3D turns occur at the exact progress points shown on the mini-map.
 */
function buildCurvaturesFromPath(
  path: LatLngPoint[],
  cumDist: number[],
  totalMeters: number
): number[] {
  if (path.length < 3 || totalMeters < 50) return [0];

  const sampleCount = 144;
  const sampled: LatLngPoint[] = new Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const d = (i / (sampleCount - 1)) * totalMeters;
    sampled[i] = samplePointAtDistance(path, cumDist, d).point;
  }

  const raw: number[] = new Array(sampleCount).fill(0);
  for (let i = 1; i < sampleCount - 1; i++) {
    const b1 = computeBearingDeg(sampled[i - 1], sampled[i]);
    const b2 = computeBearingDeg(sampled[i], sampled[i + 1]);
    let delta = b2 - b1;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    // Map geographic bearing delta into crisp, drivable 3D road curvature [-0.55, +0.55]
    raw[i] = Math.max(-0.55, Math.min(0.55, delta * 0.022));
  }

  // Two-pass 1-2-1 smoothing so corners transition naturally across 3D road segments
  let curr = raw;
  for (let pass = 0; pass < 2; pass++) {
    const next = new Array<number>(sampleCount).fill(0);
    for (let i = 1; i < sampleCount - 1; i++) {
      next[i] = curr[i - 1] * 0.25 + curr[i] * 0.5 + curr[i + 1] * 0.25;
    }
    curr = next;
  }
  return curr;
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

interface RouteLayerProps {
  origin: LatLngPoint;
  destination: LatLngPoint;
  routePath: LatLngPoint[];
  carPosition: LatLngPoint;
  carSegmentIndex: number;
  expanded: boolean;
  onRouteComputed: (data: ComputedRouteData) => void;
  onRouteUnavailable: (message: string) => void;
}

const RouteSyncLayer: React.FC<RouteLayerProps> = ({
  origin,
  destination,
  routePath,
  carPosition,
  carSegmentIndex,
  expanded,
  onRouteComputed,
  onRouteUnavailable,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const drivenPolylineRef = useRef<google.maps.Polyline | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const originRef = useRef(origin);
  const destRef = useRef(destination);
  const callbacksRef = useRef({ onRouteComputed, onRouteUnavailable });
  const lastPanAtRef = useRef(0);
  const viewportBoundsRef = useRef<google.maps.LatLngBounds | null>(null);

  useEffect(() => {
    originRef.current = origin;
    destRef.current = destination;
    callbacksRef.current = { onRouteComputed, onRouteUnavailable };
  });

  const originKey = `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}`;
  const destKey = `${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}`;

  useEffect(() => {
    if (!routesLib || !map) return;

    const requestKey = `${originKey}->${destKey}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: originRef.current,
        destination: destRef.current,
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        const primaryRoute = routes?.[0];
        if (!primaryRoute) {
          callbacksRef.current.onRouteUnavailable(
            'Rute darat tidak ditemukan antara dua titik ini. Menggunakan jalur simulasi langsung.'
          );
          return;
        }

        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#f59e0b',
            strokeWeight: 5,
            strokeOpacity: 0.9,
            zIndex: 10,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          viewportBoundsRef.current = primaryRoute.viewport;
          if (expanded) {
            map.fitBounds(primaryRoute.viewport);
          }
        }

        const rawPath = primaryRoute.path ?? [];
        const pathPoints: LatLngPoint[] = rawPath.map((pt) => {
          const rec = pt as unknown as { lat?: number | (() => number); lng?: number | (() => number) };
          return {
            lat: typeof rec.lat === 'function' ? rec.lat() : Number(rec.lat ?? 0),
            lng: typeof rec.lng === 'function' ? rec.lng() : Number(rec.lng ?? 0),
          };
        });

        if (pathPoints.length >= 2) {
          const { cumDist, totalMeters } = buildCumulativeDistances(pathPoints);
          callbacksRef.current.onRouteComputed({
            path: pathPoints,
            curvatures: buildCurvaturesFromPath(pathPoints, cumDist, totalMeters),
            distanceMeters: primaryRoute.distanceMeters ?? Math.round(totalMeters),
            durationMillis: primaryRoute.durationMillis ?? 3600000,
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        console.error('Error computing routes:', err);
        callbacksRef.current.onRouteUnavailable(
          'Tidak dapat memuat rute jalan raya saat ini. Menggunakan jalur simulasi langsung.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey, expanded]);

  // Fit bounds when user expands the world map; focus tightly on car in mini-map mode
  useEffect(() => {
    if (!map) return;
    if (expanded && viewportBoundsRef.current) {
      map.fitBounds(viewportBoundsRef.current);
    } else if (!expanded) {
      map.setZoom(12);
      map.setCenter(carPosition);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, expanded, originKey, destKey]);

  // Render emerald driven-progress polyline up to carPosition
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps) return;
    if (!drivenPolylineRef.current) {
      drivenPolylineRef.current = new google.maps.Polyline({
        strokeColor: '#10b981',
        strokeWeight: 6,
        strokeOpacity: 0.95,
        zIndex: 20,
        map,
      });
    } else if (drivenPolylineRef.current.getMap() !== map) {
      drivenPolylineRef.current.setMap(map);
    }

    if (routePath.length >= 2) {
      const passed = routePath.slice(0, Math.min(routePath.length, carSegmentIndex + 1));
      passed.push(carPosition);
      drivenPolylineRef.current.setPath(passed);
    } else {
      drivenPolylineRef.current.setPath([]);
    }
  }, [map, routePath, carPosition, carSegmentIndex]);

  // Follow car smoothly on mini-map when collapsed
  useEffect(() => {
    if (!map || expanded) return;
    const now = performance.now();
    if (now - lastPanAtRef.current > 140) {
      lastPanAtRef.current = now;
      map.panTo(carPosition);
    }
  }, [map, expanded, carPosition]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      if (drivenPolylineRef.current) {
        drivenPolylineRef.current.setMap(null);
        drivenPolylineRef.current = null;
      }
    };
  }, []);

  return null;
};

export const GoogleMapsRouteTracker: React.FC<GoogleMapsRouteTrackerProps> = ({
  origin,
  destination,
  originName,
  destinationName,
  progress01,
  expanded,
  onRouteComputed,
  onRouteUnavailable,
}) => {
  const [routePath, setRoutePath] = useState<LatLngPoint[]>([origin, destination]);

  useEffect(() => {
    setRoutePath([origin, destination]);
  }, [origin, destination]);

  const handleComputed = (data: ComputedRouteData) => {
    setRoutePath(data.path);
    onRouteComputed(data);
  };

  const { cumDist, totalMeters } = useMemo(
    () => buildCumulativeDistances(routePath),
    [routePath]
  );

  const { point: carPosition, index: carSegmentIndex, headingDeg } = useMemo(
    () => samplePointAtDistance(routePath, cumDist, progress01 * totalMeters),
    [routePath, cumDist, totalMeters, progress01]
  );

  return (
    <div className="w-full h-full relative">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={origin}
        defaultZoom={expanded ? 6 : 12}
        gestureHandling={expanded ? 'greedy' : 'none'}
        disableDefaultUI={!expanded}
        mapTypeControl={expanded}
        streetViewControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <RouteSyncLayer
          origin={origin}
          destination={destination}
          routePath={routePath}
          carPosition={carPosition}
          carSegmentIndex={carSegmentIndex}
          expanded={expanded}
          onRouteComputed={handleComputed}
          onRouteUnavailable={onRouteUnavailable}
        />

        {/* Origin Marker */}
        <AdvancedMarker position={origin} title={originName}>
          <Pin background="#0f766e" borderColor="#115e59" glyphColor="#f8fafc" scale={0.8} />
        </AdvancedMarker>

        {/* Destination Marker */}
        <AdvancedMarker position={destination} title={destinationName}>
          <Pin background="#e11d48" borderColor="#9f1239" glyphColor="#f8fafc" scale={0.85} />
        </AdvancedMarker>

        {/* Live Directional Player Car Marker */}
        <AdvancedMarker position={carPosition} title="Mobil Anda" zIndex={50}>
          <div className="relative w-7 h-7 flex items-center justify-center">
            <div className="absolute inset-0 rounded-full bg-amber-400/30 border border-amber-300/60" />
            <svg
              viewBox="0 0 24 24"
              className="w-5 h-5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
              style={{ transform: `rotate(${headingDeg}deg)` }}
            >
              <path
                d="M12 2L19.5 20L12 16L4.5 20L12 2Z"
                fill="#F59E0B"
                stroke="#0F172A"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </AdvancedMarker>
      </GoogleMap>
    </div>
  );
};
