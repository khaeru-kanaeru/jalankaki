const EARTH_RADIUS_M = 6371000;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Normalize angle to [0, 360) */
export function normalizeHeading(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Shortest signed angle difference from a to b in [-180, 180] */
export function shortestAngleDelta(fromDeg: number, toDegVal: number): number {
  let diff = ((toDegVal - fromDeg + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return diff;
}

/** Haversine distance in meters between two WGS84 coordinates */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/** Forward compass bearing in degrees [0, 360) from point 1 to point 2 */
export function bearingDegrees(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return normalizeHeading(toDeg(Math.atan2(y, x)));
}

/** Compute a destination coordinate offset by distance (meters) and bearing (degrees) */
export function offsetLatLng(
  lat: number,
  lng: number,
  distanceMeters: number,
  bearingDeg: number
): { lat: number; lng: number } {
  const angularDist = distanceMeters / EARTH_RADIUS_M;
  const brng = toRad(bearingDeg);
  const phi1 = toRad(lat);
  const lam1 = toRad(lng);

  const phi2 = Math.asin(
    Math.sin(phi1) * Math.cos(angularDist) +
      Math.cos(phi1) * Math.sin(angularDist) * Math.cos(brng)
  );
  const lam2 =
    lam1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angularDist) * Math.cos(phi1),
      Math.cos(angularDist) - Math.sin(phi1) * Math.sin(phi2)
    );

  return {
    lat: toDeg(phi2),
    lng: ((toDeg(lam2) + 540) % 360) - 180,
  };
}

/** Indonesian compass cardinal label */
export function compassCardinal(headingDeg: number): string {
  const labels = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL'];
  const idx = Math.round(normalizeHeading(headingDeg) / 45) % 8;
  return labels[idx];
}

/** Format distance cleanly in meters or kilometers */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  if (meters < 10000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters / 1000)} km`;
}
