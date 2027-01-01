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

/** Nearest known Irish town to a GPS fix (town-level label for header/profile). */
export function nearestTownLocation(coords: { latitude: number; longitude: number }): GeoLocation {
  let best = IRISH_LOCATIONS[0];
  let bestD = Infinity;
  for (const loc of IRISH_LOCATIONS) {
    const dLat = loc.latitude - coords.latitude;
    const dLon = (loc.longitude - coords.longitude) * Math.cos((coords.latitude * Math.PI) / 180);
    const d = dLat * dLat + dLon * dLon;
    if (d < bestD) { bestD = d; best = loc; }
  }
  return { ...best, country: best.country || 'Ireland', countryCode: best.countryCode || 'IE' };
}

/**
 * Town-level version safe to persist on the profile: known-town
 * coordinates when the town is known, otherwise coords rounded to
 * ~1 km (2 dp). Precise GPS fixes are never stored server-side.
 */
export function townLevelLocation(loc: GeoLocation): GeoLocation {
  const known = IRISH_LOCATIONS.find((l) => l.town === loc.town && l.county === loc.county)
    || IRISH_LOCATIONS.find((l) => l.town === loc.town);
  if (known) return { ...loc, latitude: known.latitude, longitude: known.longitude, county: known.county };
  return {
    ...loc,
    latitude: Math.round(loc.latitude * 100) / 100,
    longitude: Math.round(loc.longitude * 100) / 100,
  };
}

/** Only real GPS fixes (or an explicit manual pick) may update the profile. IP/network guesses must not overwrite it (ISPs often geolocate to Dublin). */
export function shouldPersistLocation(source: string): boolean {
  return source === 'gps_high' || source === 'gps_low' || source === 'manual';
}
