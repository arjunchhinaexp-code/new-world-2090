import { describe, expect, it } from 'vitest';
import { decodeTrip, encodeTrip } from '../src/trip/shareLink';

const a = { label: 'Café de Flore, 172 Bd Saint-Germain', detail: 'Paris', lngLat: [2.33264, 48.85412] as [number, number] };
const b = { label: '100% & more + stuff', detail: '', lngLat: [-118.24368, 34.05223] as [number, number] };

describe('share links', () => {
  it('round-trips a trip through the address', () => {
    const back = decodeTrip('#' + encodeTrip(a, b, 'night'));
    expect(back).not.toBeNull();
    expect(back!.a.label).toBe(a.label);
    expect(back!.b.label).toBe(b.label);
    expect(back!.a.lngLat[0]).toBeCloseTo(a.lngLat[0], 5);
    expect(back!.b.lngLat[1]).toBeCloseTo(b.lngLat[1], 5);
    expect(back!.tod).toBe('night');
  });

  it('rejects addresses that do not hold two valid places', () => {
    expect(decodeTrip('')).toBeNull();
    expect(decodeTrip('#a=1,2,x')).toBeNull();
    expect(decodeTrip('#a=abc,2,x&b=3,4,y')).toBeNull();
    expect(decodeTrip('#a=10,95,x&b=3,4,y')).toBeNull();
    expect(decodeTrip('#a=,,x&b=3,4,y')).toBeNull();
  });

  it('survives hostile or broken labels', () => {
    const t = decodeTrip('#a=1,2,%E0%A4%A&b=3,4,' + 'x'.repeat(500) + '&when=sideways');
    expect(t).not.toBeNull();
    expect(t!.b.label.length).toBeLessThanOrEqual(80);
    expect(t!.tod).toBeNull();
    expect(decodeTrip('#a=1,2,&b=3,4,')!.a.label).toBe('Pinned spot');
  });
});
