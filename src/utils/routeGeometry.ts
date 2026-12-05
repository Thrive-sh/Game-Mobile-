import { LatLngPoint } from '../data/worldStages';

const EARTH_RADIUS_M = 6371000;

export function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLat = lat2 - lat1;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function buildCumulativeDistances(path: LatLngPoint[]): {
  cumDist: number[];
  totalMeters: number;
} {
  if (path.length === 0) return { cumDist: [], totalMeters: 0 };
  const cumDist = new Array<number>(path.length);
  cumDist[0] = 0;
  for (let i = 1; i < path.length; i++) {
    cumDist[i] = cumDist[i - 1] + haversineMeters(path[i - 1], path[i]);
  }
  return { cumDist, totalMeters: cumDist[path.length - 1] };
}

export function computeBearingDeg(a: LatLngPoint, b: LatLngPoint): number {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

export function normalizeAngleDeg(delta: number): number {
  let d = delta;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

export function samplePointAtDistance(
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
 * Generates a realistic curved highway path between two coordinates (Catmull-Rom spline
 * over seeded intermediate bends) so even custom routes without live API response
 * exhibit synchronized, realistic bends on BOTH the mini-map and the 3D road.
 */
export function buildProceduralHighwayPath(
  origin: LatLngPoint,
  destination: LatLngPoint,
  controlWaypoints?: LatLngPoint[]
): LatLngPoint[] {
  const anchors: LatLngPoint[] =
    controlWaypoints && controlWaypoints.length >= 2
      ? controlWaypoints
      : (() => {
          const dLat = destination.lat - origin.lat;
          const dLng = destination.lng - origin.lng;
          const chordDeg = Math.hypot(dLat, dLng);
          if (chordDeg < 0.0005) return [origin, destination];

          // Perpendicular unit vector for natural highway S-bends
          const perpLat = -dLng / chordDeg;
          const perpLng = dLat / chordDeg;
          const seed = Math.abs(Math.sin(origin.lat * 12.9898 + destination.lng * 78.233));

          const pts: LatLngPoint[] = [origin];
          const knotCount = 7;
          for (let i = 1; i <= knotCount; i++) {
            const t = i / (knotCount + 1);
            const wave =
              Math.sin(t * Math.PI * 2.5 + seed * 5.2) * 0.085 +
              Math.sin(t * Math.PI * 5.0 + seed * 2.1) * 0.038;
            const envelope = Math.sin(t * Math.PI); // taper cleanly into origin & destination
            const offset = wave * chordDeg * envelope;
            pts.push({
              lat: origin.lat + dLat * t + perpLat * offset,
              lng: origin.lng + dLng * t + perpLng * offset,
            });
          }
          pts.push(destination);
          return pts;
        })();

  if (anchors.length < 2) return [origin, destination];

  // Subdivide anchors with centripetal-like Catmull-Rom interpolation for smooth highway curves
  const dense: LatLngPoint[] = [];
  const subdivisions = 12;

  for (let i = 0; i < anchors.length - 1; i++) {
    const p0 = anchors[Math.max(0, i - 1)];
    const p1 = anchors[i];
    const p2 = anchors[i + 1];
    const p3 = anchors[Math.min(anchors.length - 1, i + 2)];

    const steps = i === anchors.length - 2 ? subdivisions : subdivisions - 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;

      const lat =
        0.5 *
        (2 * p1.lat +
          (-p0.lat + p2.lat) * t +
          (2 * p0.lat - 5 * p1.lat + 4 * p2.lat - p3.lat) * t2 +
          (-p0.lat + 3 * p1.lat - 3 * p2.lat + p3.lat) * t3);
      const lng =
        0.5 *
        (2 * p1.lng +
          (-p0.lng + p2.lng) * t +
          (2 * p0.lng - 5 * p1.lng + 4 * p2.lng - p3.lng) * t2 +
          (-p0.lng + 3 * p1.lng - 3 * p2.lng + p3.lng) * t3);

      dense.push({ lat, lng });
    }
  }

  return dense;
}

export interface RouteGeometryProfile {
  /** High-resolution curvature profile [-0.85 .. +0.85] sampled uniformly by distance (+ = right turn, - = left turn) */
  curvatures: number[];
  /** Unwrapped cumulative heading in radians at each sample so 3D road matches exact map bearing changes */
  headingsRad: number[];
}

/**
 * Computes a high-resolution (360-sample) curvature and cumulative heading profile
 * along the exact mini-map polyline so every left/right curve on the mini-map
 * renders with 1:1 directional and timing fidelity on the 3D highway.
 */
export function buildRouteGeometryFromPath(
  path: LatLngPoint[],
  cumDist: number[],
  totalMeters: number
): RouteGeometryProfile {
  const sampleCount = 360;
  if (path.length < 2 || totalMeters < 20) {
    return {
      curvatures: [0],
      headingsRad: [0],
    };
  }

  const sampled: LatLngPoint[] = new Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const d = (i / (sampleCount - 1)) * totalMeters;
    sampled[i] = samplePointAtDistance(path, cumDist, d).point;
  }

  // Compute segment bearings and unwrap them continuously
  const segBearingsDeg: number[] = new Array(sampleCount);
  for (let i = 0; i < sampleCount - 1; i++) {
    segBearingsDeg[i] = computeBearingDeg(sampled[i], sampled[i + 1]);
  }
  segBearingsDeg[sampleCount - 1] = segBearingsDeg[sampleCount - 2];

  // Smooth unwrapped bearings slightly (window = 1) to eliminate GPS quantization jitter while keeping every real turn crisp
  const unwrappedDeg: number[] = new Array(sampleCount);
  unwrappedDeg[0] = segBearingsDeg[0];
  for (let i = 1; i < sampleCount; i++) {
    const delta = normalizeAngleDeg(segBearingsDeg[i] - segBearingsDeg[i - 1]);
    unwrappedDeg[i] = unwrappedDeg[i - 1] + delta;
  }

  const smoothedDeg: number[] = new Array(sampleCount);
  smoothedDeg[0] = unwrappedDeg[0];
  smoothedDeg[sampleCount - 1] = unwrappedDeg[sampleCount - 1];
  for (let i = 1; i < sampleCount - 1; i++) {
    smoothedDeg[i] =
      unwrappedDeg[i - 1] * 0.22 + unwrappedDeg[i] * 0.56 + unwrappedDeg[i + 1] * 0.22;
  }

  // Convert local turn rate into normalized 3D curvature (+ = right turn, - = left turn)
  // Note: Bearing increases clockwise (North=0, East=90 -> right turn is positive delta).
  const rawCurvatures: number[] = new Array(sampleCount).fill(0);
  const headingsRad: number[] = new Array(sampleCount).fill(0);
  const baseDeg = smoothedDeg[0];

  for (let i = 0; i < sampleCount; i++) {
    headingsRad[i] = ((smoothedDeg[i] - baseDeg) * Math.PI) / 180;
    if (i > 0 && i < sampleCount - 1) {
      const turnDeg = (smoothedDeg[i + 1] - smoothedDeg[i - 1]) * 0.5;
      // Amplify subtle highway bends cleanly while clamping hairpins to drivable limits
      const scaled = Math.sign(turnDeg) * Math.pow(Math.min(1, Math.abs(turnDeg) / 14), 0.82) * 0.82;
      rawCurvatures[i] = Math.max(-0.85, Math.min(0.85, scaled));
    }
  }
  rawCurvatures[0] = rawCurvatures[1];
  rawCurvatures[sampleCount - 1] = rawCurvatures[sampleCount - 2];

  // Single light pass so transitions into corners feel natural at 200+ km/h
  const curvatures: number[] = new Array(sampleCount);
  curvatures[0] = rawCurvatures[0];
  curvatures[sampleCount - 1] = rawCurvatures[sampleCount - 1];
  for (let i = 1; i < sampleCount - 1; i++) {
    curvatures[i] =
      rawCurvatures[i - 1] * 0.2 + rawCurvatures[i] * 0.6 + rawCurvatures[i + 1] * 0.2;
  }

  return { curvatures, headingsRad };
}

export interface UpcomingTurnInfo {
  direction: 'left' | 'right' | 'straight';
  severity: 'gentle' | 'medium' | 'sharp';
  angleDeg: number;
  distanceSimMeters: number;
}

/**
 * Inspects upcoming curvature samples ahead of current progress01 to provide
 * a real-time rally/GPS turn indicator synchronized with both mini-map & 3D road.
 */
export function detectUpcomingTurn(
  curvatures: number[],
  progress01: number,
  legSimMeters: number
): UpcomingTurnInfo {
  if (curvatures.length < 4) {
    return { direction: 'straight', severity: 'gentle', angleDeg: 0, distanceSimMeters: 0 };
  }

  const lookAheadSimMeters = 190;
  const steps = 12;
  let peakAbs = 0;
  let peakVal = 0;
  let peakDist = 0;

  for (let s = 1; s <= steps; s++) {
    const dist = (s / steps) * lookAheadSimMeters;
    const p = Math.min(1, progress01 + dist / Math.max(400, legSimMeters));
    const idx = Math.min(curvatures.length - 1, Math.max(0, Math.round(p * (curvatures.length - 1))));
    const k = curvatures[idx];
    if (Math.abs(k) > peakAbs) {
      peakAbs = Math.abs(k);
      peakVal = k;
      peakDist = dist;
    }
  }

  if (peakAbs < 0.12) {
    return { direction: 'straight', severity: 'gentle', angleDeg: 0, distanceSimMeters: 0 };
  }

  const severity: 'gentle' | 'medium' | 'sharp' =
    peakAbs >= 0.48 ? 'sharp' : peakAbs >= 0.26 ? 'medium' : 'gentle';

  return {
    direction: peakVal > 0 ? 'right' : 'left',
    severity,
    angleDeg: Math.round(peakAbs * 95),
    distanceSimMeters: Math.round(peakDist),
  };
}
