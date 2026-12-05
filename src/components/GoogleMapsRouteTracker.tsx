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

function buildCurvaturesFromPath(path: LatLngPoint[]): number[] {
  if (path.length < 3) return [0];
  // Sample up to 64 evenly spaced points along real route polyline to derive road bends
  const samples = Math.min(64, path.length);
  const sampled: LatLngPoint[] = [];
  for (let i = 0; i < samples; i++) {
    const idx = Math.min(path.length - 1, Math.round((i / (samples - 1)) * (path.length - 1)));
    sampled.push(path[idx]);
  }
  const curvatures: number[] = [0];
  for (let i = 1; i < sampled.length - 1; i++) {
    const b1 = computeBearingDeg(sampled[i - 1], sampled[i]);
    const b2 = computeBearingDeg(sampled[i], sampled[i + 1]);
    let delta = b2 - b1;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    // Clamp into natural 3D driving curvature range [-0.45, +0.45]
    const clamped = Math.max(-0.45, Math.min(0.45, delta * 0.015));
    curvatures.push(clamped);
  }
  curvatures.push(0);
  return curvatures;
}

function interpolateAlongPath(path: LatLngPoint[], progress01: number): LatLngPoint {
  if (path.length === 0) return { lat: 0, lng: 0 };
  if (path.length === 1 || progress01 <= 0) return path[0];
  if (progress01 >= 1) return path[path.length - 1];

  const exactIdx = progress01 * (path.length - 1);
  const i0 = Math.floor(exactIdx);
  const i1 = Math.min(path.length - 1, i0 + 1);
  const frac = exactIdx - i0;
  return {
    lat: path[i0].lat + (path[i1].lat - path[i0].lat) * frac,
    lng: path[i0].lng + (path[i1].lng - path[i0].lng) * frac,
  };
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
  carPosition: LatLngPoint;
  expanded: boolean;
  onRouteComputed: (data: ComputedRouteData) => void;
  onRouteUnavailable: (message: string) => void;
}

const RouteSyncLayer: React.FC<RouteLayerProps> = ({
  origin,
  destination,
  carPosition,
  expanded,
  onRouteComputed,
  onRouteUnavailable,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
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
            strokeOpacity: 0.92,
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
          callbacksRef.current.onRouteComputed({
            path: pathPoints,
            curvatures: buildCurvaturesFromPath(pathPoints),
            distanceMeters: primaryRoute.distanceMeters ?? 100000,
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

  // Fit bounds when user expands the world map
  useEffect(() => {
    if (!map) return;
    if (expanded && viewportBoundsRef.current) {
      map.fitBounds(viewportBoundsRef.current);
    }
  }, [map, expanded]);

  // Follow car smoothly on mini-map when collapsed
  useEffect(() => {
    if (!map || expanded) return;
    const now = performance.now();
    if (now - lastPanAtRef.current > 250) {
      lastPanAtRef.current = now;
      map.panTo(carPosition);
    }
  }, [map, expanded, carPosition]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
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

  const carPosition = useMemo(
    () => interpolateAlongPath(routePath, progress01),
    [routePath, progress01]
  );

  return (
    <div className="w-full h-full relative">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={origin}
        defaultZoom={expanded ? 6 : 9}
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
          carPosition={carPosition}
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

        {/* Live Player Car Marker */}
        <AdvancedMarker position={carPosition} title="Mobil Anda" zIndex={50}>
          <div className="w-5 h-5 rounded-full bg-amber-400 border-2 border-slate-950 shadow-md flex items-center justify-center">
            <div className="w-2 h-2 rounded-full bg-slate-950" />
          </div>
        </AdvancedMarker>
      </GoogleMap>
    </div>
  );
};
