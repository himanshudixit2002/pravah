import { describe, expect, it } from 'vitest';
import { clusterPoints, clusterRadius, project } from './map-clusters';

interface Shop {
  readonly id: string;
  readonly latitude: number;
  readonly longitude: number;
}

const viewport = { width: 400, height: 300, padding: 20 };
const locate = (shop: Shop) => shop;

describe('map projection', () => {
  it('fits every point inside the padded viewport', () => {
    const shops: Shop[] = [
      { id: 'pune', latitude: 18.52, longitude: 73.86 },
      { id: 'delhi', latitude: 28.61, longitude: 77.21 },
      { id: 'blr', latitude: 12.97, longitude: 77.59 },
    ];
    const points = project(shops, locate, viewport);
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(20);
      expect(point.x).toBeLessThanOrEqual(380);
      expect(point.y).toBeGreaterThanOrEqual(20);
      expect(point.y).toBeLessThanOrEqual(280);
    }
  });

  it('puts the north at the top and the east on the right', () => {
    const [delhi, blr] = project(
      [
        { id: 'delhi', latitude: 28.61, longitude: 77.21 },
        { id: 'blr', latitude: 12.97, longitude: 77.59 },
      ],
      locate,
      viewport,
    );
    expect(delhi?.y).toBeLessThan(blr?.y ?? 0);
    expect(delhi?.x).toBeLessThan(blr?.x ?? 0);
  });

  it('centres a single business', () => {
    expect(project([{ id: 'one', latitude: 18.5, longitude: 73.8 }], locate, viewport)[0]).toMatchObject({
      x: 200,
      y: 150,
    });
  });

  it('returns nothing for no businesses', () => {
    expect(project([], locate, viewport)).toEqual([]);
  });
});

describe('clustering', () => {
  it('groups nearby points and keeps distant ones apart', () => {
    const shops: Shop[] = [
      { id: 'b', latitude: 18.52, longitude: 73.86 },
      { id: 'a', latitude: 18.521, longitude: 73.861 },
      { id: 'c', latitude: 28.61, longitude: 77.21 },
    ];
    const clusters = clusterPoints(project(shops, locate, viewport), 48, (shop) => shop.id);
    expect(clusters).toHaveLength(2);
    const pune = clusters.find((cluster) => cluster.items.length === 2);
    expect(pune?.key).toBe('a');
    expect(pune?.items.map((shop) => shop.id).sort()).toEqual(['a', 'b']);
  });

  it('is stable: the same input gives the same clusters in the same order', () => {
    const shops: Shop[] = [
      { id: 'x', latitude: 10, longitude: 70 },
      { id: 'y', latitude: 20, longitude: 80 },
    ];
    const first = clusterPoints(project(shops, locate, viewport), 32, (shop) => shop.id);
    const second = clusterPoints(project([...shops].reverse(), locate, viewport), 32, (shop) => shop.id);
    expect(second.map((cluster) => cluster.key)).toEqual(first.map((cluster) => cluster.key));
  });

  it('grows bubbles with the square root of their size, within bounds', () => {
    expect(clusterRadius(1)).toBe(10);
    expect(clusterRadius(5)).toBe(18);
    expect(clusterRadius(10_000)).toBe(28);
  });
});
