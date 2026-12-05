import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { LatLngPoint } from '../data/worldStages';
import {
  buildCumulativeDistances,
  buildProceduralHighwayPath,
  buildRouteGeometryFromPath,
  samplePointAtDistance,
} from '../utils/routeGeometry';

export interface ComputedRouteData {
  path: LatLngPoint[];
  curvatures: number[];
  headingsRad: number[];
  distanceMeters: number;
  durationMillis: number;
  isLiveGoogleRoute: boolean;
}

interface GoogleMapsRouteTrackerProps {
  origin: LatLngPoint;
  destination: LatLngPoint;
  originName: string;
  destinationName: string;
  fallbackWaypoints?: LatLngPoint[];
  progress01: number;
  lateralOffsetNormalized?: number;
  expanded: boolean;
  quotaExceeded?: boolean;
  hasMapsApiKey?: boolean;
  onRouteComputed: (data: ComputedRouteData) => void;
  onRouteUnavailable: (message: string) => void;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QuotaExceeded')
  );
}

interface RadarMiniMapProps {
  routePath: LatLngPoint[];
  cumDist: number[];
  totalMeters: number;
  originName: string;
  destinationName: string;
  progress01: number;
  lateralOffsetNormalized: number;
  expanded: boolean;
}

/**
 * Interactive / Heading-Up GPS Radar & Full-Route Vector Map.
 * Guarantees crisp mini-map visualization (even without a Google Maps API key or on quota limits)
 * and renders the EXACT same polyline geometry that drives the 3D road ribbon.
 */
const VectorRouteMapCanvas: React.FC<RadarMiniMapProps> = ({
  routePath,
  cumDist,
  totalMeters,
  originName,
  destinationName,
  progress01,
  lateralOffsetNormalized,
  expanded,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || routePath.length < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || (expanded ? 640 : 224);
    const h = canvas.clientHeight || (expanded ? 420 : 160);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Dark automotive navigation background
    ctx.fillStyle = '#0d1522';
    ctx.fillRect(0, 0, w, h);

    const targetMeters = Math.max(0, Math.min(totalMeters, progress01 * totalMeters));
    const { point: carPt, index: carIdx, headingDeg } = samplePointAtDistance(
      routePath,
      cumDist,
      targetMeters
    );

    const cosLat = Math.max(0.2, Math.cos((carPt.lat * Math.PI) / 180));

    if (!expanded) {
      // HEADING-UP GPS NAVIGATION MODE:
      // Car sits at lower-center facing UP (-Y on canvas), so a curve to the RIGHT on the mini-map
      // is literally a curve to the RIGHT on the 3D road in front of the player!
      const headingRad = (headingDeg * Math.PI) / 180;
      const cosH = Math.cos(headingRad);
      const sinH = Math.sin(headingRad);

      // Visible ahead window ~ 14% of total route (clamped for clear turn preview)
      const windowMeters = Math.max(1800, Math.min(22000, totalMeters * 0.14));
      const pxPerMeter = (h * 0.72) / windowMeters;
      const cx = w * 0.5;
      const cy = h * 0.74;

      const projectHeadingUp = (pt: LatLngPoint): [number, number] => {
        const eastM = (pt.lng - carPt.lng) * 111320 * cosLat;
        const northM = (pt.lat - carPt.lat) * 110540;
        // Rotate by +headingRad so forward direction aligns with canvas -Y (up)
        const rightM = eastM * cosH - northM * sinH;
        const fwdM = eastM * sinH + northM * cosH;
        return [cx + rightM * pxPerMeter, cy - fwdM * pxPerMeter];
      };

      // Subtle radar range rings & grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
      ctx.lineWidth = 1;
      [0.28, 0.56].forEach((rFrac) => {
        ctx.beginPath();
        ctx.arc(cx, cy, h * rFrac, 0, Math.PI * 2);
        ctx.stroke();
      });

      // Road casing (dark border)
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      routePath.forEach((pt, idx) => {
        const [x, y] = projectHeadingUp(pt);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.95)';
      ctx.lineWidth = 10;
      ctx.stroke();

      // Upcoming route polyline (Amber)
      ctx.beginPath();
      for (let i = Math.max(0, carIdx); i < routePath.length; i++) {
        const pt = i === carIdx ? carPt : routePath[i];
        const [x, y] = projectHeadingUp(pt);
        if (i === carIdx) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 5;
      ctx.stroke();

      // Driven route polyline (Emerald)
      ctx.beginPath();
      for (let i = 0; i <= carIdx; i++) {
        const [x, y] = projectHeadingUp(routePath[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      const [carCanvasX, carCanvasY] = projectHeadingUp(carPt);
      ctx.lineTo(carCanvasX, carCanvasY);
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 5;
      ctx.stroke();

      // Destination flag pin if in range
      const [destX, destY] = projectHeadingUp(routePath[routePath.length - 1]);
      if (destX >= -10 && destX <= w + 10 && destY >= -10 && destY <= h + 10) {
        ctx.fillStyle = '#e11d48';
        ctx.beginPath();
        ctx.arc(destX, destY, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Player Car Marker (shifted slightly left/right with actual lane position!)
      const laneShiftPx = lateralOffsetNormalized * 5.5;
      ctx.save();
      ctx.translate(cx + laneShiftPx, cy);

      // Headlight cone
      const coneGrad = ctx.createLinearGradient(0, 0, 0, -34);
      coneGrad.addColorStop(0, 'rgba(251, 191, 36, 0.36)');
      coneGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-14, -34);
      ctx.lineTo(14, -34);
      ctx.closePath();
      ctx.fill();

      // Arrow chevron pointing UP (forward)
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(7, 7);
      ctx.lineTo(0, 3.5);
      ctx.lineTo(-7, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // North compass badge in top-left corner
      ctx.save();
      ctx.translate(20, 20);
      ctx.fillStyle = 'rgba(11, 15, 23, 0.82)';
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.rotate(headingRad);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(3.5, 1);
      ctx.lineTo(-3.5, 1);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(0, 8);
      ctx.lineTo(3.5, 1);
      ctx.lineTo(-3.5, 1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else {
      // EXPANDED FULL WORLD ROUTE OVERVIEW (North-Up Bounding Box)
      let minLat = Infinity;
      let maxLat = -Infinity;
      let minLng = Infinity;
      let maxLng = -Infinity;
      routePath.forEach((p) => {
        if (p.lat < minLat) minLat = p.lat;
        if (p.lat > maxLat) maxLat = p.lat;
        if (p.lng < minLng) minLng = p.lng;
        if (p.lng > maxLng) maxLng = p.lng;
      });

      const pad = 48;
      const spanX = Math.max(0.01, (maxLng - minLng) * cosLat);
      const spanY = Math.max(0.01, maxLat - minLat);
      const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
      const midLng = (minLng + maxLng) * 0.5;
      const midLat = (minLat + maxLat) * 0.5;

      const projectOverview = (pt: LatLngPoint): [number, number] => [
        w * 0.5 + (pt.lng - midLng) * cosLat * scale,
        h * 0.5 - (pt.lat - midLat) * scale,
      ];

      // Subtle lat/lng grid lines
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < w; gx += 64) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 40; gy < h; gy += 64) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Full route Amber line
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      routePath.forEach((pt, idx) => {
        const [x, y] = projectOverview(pt);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 5;
      ctx.stroke();

      // Driven Emerald line
      ctx.beginPath();
      for (let i = 0; i <= carIdx; i++) {
        const [x, y] = projectOverview(routePath[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      const [carX, carY] = projectOverview(carPt);
      ctx.lineTo(carX, carY);
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 6;
      ctx.stroke();

      // Origin & Destination Pins + Labels
      const [ox, oy] = projectOverview(routePath[0]);
      const [dx, dy] = projectOverview(routePath[routePath.length - 1]);

      ctx.fillStyle = '#10b981';
      ctx.beginPath();
      ctx.arc(ox, oy, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.arc(dx, dy, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(originName, ox + 10, oy + 4);
      ctx.fillText(destinationName, dx + 10, dy + 4);

      // Directional car marker
      ctx.save();
      ctx.translate(carX, carY);
      ctx.rotate((headingDeg * Math.PI) / 180);
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(7, 8);
      ctx.lineTo(0, 4);
      ctx.lineTo(-7, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [
    routePath,
    cumDist,
    totalMeters,
    originName,
    destinationName,
    progress01,
    lateralOffsetNormalized,
    expanded,
  ]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
};

interface RouteLayerProps {
  origin: LatLngPoint;
  destination: LatLngPoint;
  routePath: LatLngPoint[];
  carPosition: LatLngPoint;
  carHeadingDeg: number;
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
  carHeadingDeg,
  carSegmentIndex,
  expanded,
  onRouteComputed,
  onRouteUnavailable,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const fallbackPolylineRef = useRef<google.maps.Polyline | null>(null);
  const drivenPolylineRef = useRef<google.maps.Polyline | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const originRef = useRef(origin);
  const destRef = useRef(destination);
  const callbacksRef = useRef({ onRouteComputed, onRouteUnavailable });
  const lastPanAtRef = useRef(0);
  const viewportBoundsRef = useRef<google.maps.LatLngBounds | null>(null);
  const hasLiveRouteRef = useRef(false);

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
      hasLiveRouteRef.current = false;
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
          hasLiveRouteRef.current = false;
          callbacksRef.current.onRouteUnavailable(
            'Menggunakan geometri jalur jalan tersinkronisasi.'
          );
          return;
        }

        hasLiveRouteRef.current = true;
        if (fallbackPolylineRef.current) {
          fallbackPolylineRef.current.setMap(null);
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
          const rec = pt as unknown as {
            lat?: number | (() => number);
            lng?: number | (() => number);
          };
          return {
            lat: typeof rec.lat === 'function' ? rec.lat() : Number(rec.lat ?? 0),
            lng: typeof rec.lng === 'function' ? rec.lng() : Number(rec.lng ?? 0),
          };
        });

        if (pathPoints.length >= 2) {
          const { cumDist, totalMeters } = buildCumulativeDistances(pathPoints);
          const { curvatures, headingsRad } = buildRouteGeometryFromPath(
            pathPoints,
            cumDist,
            totalMeters
          );
          callbacksRef.current.onRouteComputed({
            path: pathPoints,
            curvatures,
            headingsRad,
            distanceMeters: primaryRoute.distanceMeters ?? Math.round(totalMeters),
            durationMillis: primaryRoute.durationMillis ?? 3600000,
            isLiveGoogleRoute: true,
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        hasLiveRouteRef.current = false;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        console.error('Error computing routes:', err);
        callbacksRef.current.onRouteUnavailable(
          'Menggunakan geometri jalur jalan tersinkronisasi.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey, expanded]);

  // Render fallback polyline onto Google Map whenever live Routes API hasn't replaced it
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps) return;
    if (hasLiveRouteRef.current) {
      fallbackPolylineRef.current?.setMap(null);
      return;
    }
    if (!fallbackPolylineRef.current) {
      fallbackPolylineRef.current = new google.maps.Polyline({
        strokeColor: '#f59e0b',
        strokeWeight: 5,
        strokeOpacity: 0.9,
        zIndex: 10,
        map,
      });
    } else if (fallbackPolylineRef.current.getMap() !== map) {
      fallbackPolylineRef.current.setMap(map);
    }
    fallbackPolylineRef.current.setPath(routePath);
  }, [map, routePath]);

  // Fit bounds when user expands the world map; orient heading-up in mini-map mode
  useEffect(() => {
    if (!map) return;
    if (expanded) {
      try {
        map.setHeading?.(0);
        map.setTilt?.(0);
      } catch {
        // ignore if vector heading not supported
      }
      if (viewportBoundsRef.current) {
        map.fitBounds(viewportBoundsRef.current);
      } else if (routePath.length >= 2 && typeof google !== 'undefined' && google.maps) {
        const bounds = new google.maps.LatLngBounds();
        routePath.forEach((pt) => bounds.extend(pt));
        map.fitBounds(bounds);
      }
    } else {
      map.setZoom(14);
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

  // Follow car smoothly & rotate map heading-up (so map right == 3D road right!) when collapsed
  useEffect(() => {
    if (!map || expanded) return;
    const now = performance.now();
    if (now - lastPanAtRef.current > 110) {
      lastPanAtRef.current = now;
      map.panTo(carPosition);
      try {
        map.setHeading?.(carHeadingDeg);
      } catch {
        // ignore if raster fallback
      }
    }
  }, [map, expanded, carPosition, carHeadingDeg]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      if (fallbackPolylineRef.current) {
        fallbackPolylineRef.current.setMap(null);
        fallbackPolylineRef.current = null;
      }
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
  fallbackWaypoints,
  progress01,
  lateralOffsetNormalized = 0,
  expanded,
  quotaExceeded = false,
  hasMapsApiKey = false,
  onRouteComputed,
  onRouteUnavailable,
}) => {
  // Build immediate realistic highway path so mini-map & 3D road are 100% synchronized from frame 0
  const initialHighwayPath = useMemo(
    () => buildProceduralHighwayPath(origin, destination, fallbackWaypoints),
    [origin, destination, fallbackWaypoints]
  );

  const [routePath, setRoutePath] = useState<LatLngPoint[]>(initialHighwayPath);
  const onRouteComputedRef = useRef(onRouteComputed);

  useEffect(() => {
    onRouteComputedRef.current = onRouteComputed;
  });

  // Immediately emit synchronized geometry when stage or custom route changes
  useEffect(() => {
    setRoutePath(initialHighwayPath);
    const { cumDist, totalMeters } = buildCumulativeDistances(initialHighwayPath);
    const { curvatures, headingsRad } = buildRouteGeometryFromPath(
      initialHighwayPath,
      cumDist,
      totalMeters
    );
    onRouteComputedRef.current({
      path: initialHighwayPath,
      curvatures,
      headingsRad,
      distanceMeters: Math.max(1000, Math.round(totalMeters)),
      durationMillis: Math.round((totalMeters / 25) * 1000),
      isLiveGoogleRoute: false,
    });
  }, [initialHighwayPath]);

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

  // In compact HUD mode we ALWAYS use the Heading-Up GPS Radar overlay if no API key / quota exceeded,
  // OR even with Google Maps we render Google Maps in expanded view and Heading-Up synchronized radar in compact view
  // unless live Google Maps API key is active & healthy.
  const useVectorRadar = !hasMapsApiKey || quotaExceeded || !expanded;

  return (
    <div className="w-full h-full relative">
      {/* Keep live GoogleMap mounted when API key is configured so Route.computeRoutes fetches real highway geometry */}
      {hasMapsApiKey && !quotaExceeded && (
        <div
          className={
            expanded
              ? 'w-full h-full'
              : 'absolute inset-0 opacity-0 pointer-events-none'
          }
        >
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={origin}
            defaultZoom={expanded ? 6 : 14}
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
              carHeadingDeg={headingDeg}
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
      )}

      {/* Synchronized Heading-Up Mini-Map (compact HUD) or Fallback Full Map (expanded without API key) */}
      {useVectorRadar && (
        <div className="w-full h-full relative">
          <VectorRouteMapCanvas
            routePath={routePath}
            cumDist={cumDist}
            totalMeters={totalMeters}
            originName={originName}
            destinationName={destinationName}
            progress01={progress01}
            lateralOffsetNormalized={lateralOffsetNormalized}
            expanded={expanded}
          />
          {!expanded && (
            <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-[#0B0F17]/80 border border-white/10 text-[9px] font-mono-num text-amber-300 pointer-events-none">
              GPS SYNC
            </div>
          )}
        </div>
      )}
    </div>
  );
};
