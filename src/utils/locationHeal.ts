import { IRISH_LOCATIONS } from '../data/locations';
import type { GeoLocation } from '../types';

export const DUBLIN_DEFAULT = { latitude: 53.3498, longitude: -6.2603 };

/**
 * Early signups / API-created profiles stored Dublin default coordinates
 * next to a non-Dublin town. Heal on read: known town + exactly-Dublin
 * coords (or missing coords) → the town's real coordinates.
 */
export function healLocation<T extends Partial<GeoLocation> | null | undefined>(loc: T): T {
  if (!loc || !loc.town || loc.town === 'Dublin City') return loc;
  const bad =
    !loc.latitude || !loc.longitude ||
    (loc.latitude === DUBLIN_DEFAULT.latitude && loc.longitude === DUBLIN_DEFAULT.longitude);
  if (!bad) return loc;
  const known = IRISH_LOCATIONS.find((l) => l.town === loc.town);
  return known ? { ...loc, latitude: known.latitude, longitude: known.longitude, county: loc.county || known.county } : loc;
}
