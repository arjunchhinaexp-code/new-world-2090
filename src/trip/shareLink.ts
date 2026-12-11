// A trip written into the page address, so a copied link reproduces it.

import type { Place } from './geocode';
import type { TimeOfDay } from './timeModel';

export interface SharedTrip {
  a: Place;
  b: Place;
  tod: TimeOfDay | null;
}

function encodePlace(p: Place): string {
  return `${p.lngLat[0].toFixed(5)},${p.lngLat[1].toFixed(5)},${encodeURIComponent(p.label)}`;
}

/** The part of the address after the #. */
export function encodeTrip(a: Place, b: Place, tod: TimeOfDay): string {
  return `a=${encodePlace(a)}&b=${encodePlace(b)}&when=${tod}`;
}

function decodePlace(v: string | null): Place | null {
  if (!v) return null;
  const [lng, lat, ...rest] = v.split(',');
  const x = Number(lng);
  const y = Number(lat);
  if (lng === '' || lat === '' || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(y) > 85 || Math.abs(x) > 180) return null;
  // The label is shown as text only, and never trusted for more than that.
  const label = rest.join(',').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80);
  return { label: label || 'Pinned spot', detail: '', lngLat: [x, y] };
}

/** Read a trip back out of the address; null if it does not hold a valid one. */
export function decodeTrip(hash: string): SharedTrip | null {
  const h = new URLSearchParams(hash.replace(/^#/, ''));
  const a = decodePlace(h.get('a'));
  const b = decodePlace(h.get('b'));
  if (!a || !b) return null;
  const when = h.get('when');
  return { a, b, tod: when === 'rush' || when === 'day' || when === 'night' ? when : null };
}
