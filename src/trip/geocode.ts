// Address search, using Photon (a free geocoder built on OpenStreetMap data).

import { haversine, type LngLat } from '../geo';
import { CITIES } from '../sky/globalTraffic';

export interface Place {
  label: string;
  /** Second line: city, region, country. */
  detail: string;
  lngLat: LngLat;
}

const PHOTON = 'https://photon.komoot.io';

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: Record<string, string | undefined>;
}

function toPlace(f: PhotonFeature): Place {
  const p = f.properties;
  const street = p.street ? (p.housenumber ? `${p.housenumber} ${p.street}` : p.street) : undefined;
  const label = p.name ?? street ?? p.city ?? p.county ?? p.state ?? p.country ?? 'Unnamed place';
  const parts = [p.name && street ? street : undefined, p.city ?? p.county, p.state, p.country].filter(
    (v, i, arr): v is string => !!v && v !== label && arr.indexOf(v) === i,
  );
  return { label, detail: parts.join(', '), lngLat: [f.geometry.coordinates[0], f.geometry.coordinates[1]] };
}

export async function searchPlaces(query: string, near: LngLat | null, signal?: AbortSignal): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = new URL(`${PHOTON}/api/`);
  url.searchParams.set('q', q);
  url.searchParams.set('limit', '6');
  url.searchParams.set('lang', 'en');
  if (near) {
    url.searchParams.set('lat', near[1].toFixed(3));
    url.searchParams.set('lon', near[0].toFixed(3));
  }
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(String(res.status));
    const json = (await res.json()) as { features: PhotonFeature[] };
    return json.features.map(toPlace);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    // Search service unreachable: fall back to the cities bundled with the game.
    const needle = q.toLowerCase();
    return CITIES.filter((c) => c.name.toLowerCase().startsWith(needle))
      .slice(0, 6)
      .map((c) => ({ label: c.name, detail: c.country, lngLat: c.lngLat }));
  }
}

export function nearestCity(p: LngLat): { name: string; dist: number } {
  let best = CITIES[0];
  let bestD = Infinity;
  for (const c of CITIES) {
    if (Math.abs(c.lngLat[1] - p[1]) > 12) continue;
    const d = haversine(p, c.lngLat);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return { name: best.name, dist: bestD };
}

function coordLabel(p: LngLat): string {
  const ns = p[1] >= 0 ? 'N' : 'S';
  const ew = p[0] >= 0 ? 'E' : 'W';
  return `${Math.abs(p[1]).toFixed(3)}° ${ns}, ${Math.abs(p[0]).toFixed(3)}° ${ew}`;
}

/** A name for a spot the player clicked on the map. */
export async function describePoint(p: LngLat): Promise<Place> {
  const fallback = (): Place => {
    const c = nearestCity(p);
    if (c.dist < 60000) return { label: `Near ${c.name}`, detail: coordLabel(p), lngLat: p };
    return { label: 'Pinned spot', detail: coordLabel(p), lngLat: p };
  };
  try {
    const url = new URL(`${PHOTON}/reverse`);
    url.searchParams.set('lat', p[1].toFixed(5));
    url.searchParams.set('lon', p[0].toFixed(5));
    url.searchParams.set('lang', 'en');
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return fallback();
    const json = (await res.json()) as { features: PhotonFeature[] };
    if (!json.features.length) return fallback();
    const place = toPlace(json.features[0]);
    return { ...place, lngLat: p };
  } catch {
    return fallback();
  }
}
