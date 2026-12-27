import { type GeoPoint } from './types';

/**
 * The directory's map view without a map provider (`TODO(later-map-provider)`): businesses are
 * projected onto an SVG canvas fitted to their bounding box (equirectangular, with the longitude
 * scaled by the cosine of the mean latitude so shapes stay true near the equator and in the north),
 * then grouped into clusters on a pixel grid so a city with fifty shops reads as one bubble.
 */

export interface MapViewport {
  readonly width: number;
  readonly height: number;
  /** Space kept free at every edge, in pixels. */
  readonly padding: number;
}

export interface ProjectedPoint<T> {
  readonly item: T;
  readonly x: number;
  readonly y: number;
}

export interface MapCluster<T> {
  /** Stable for the same members: the smallest member key. */
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly items: readonly T[];
}

const DEG_TO_RAD = Math.PI / 180;

export function project<T>(
  items: readonly T[],
  locate: (item: T) => GeoPoint,
  viewport: MapViewport,
): ProjectedPoint<T>[] {
  if (items.length === 0) return [];
  const points = items.map(locate);
  const lats = points.map((p) => p.latitude);
  const lngs = points.map((p) => p.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const lngScale = Math.cos(((minLat + maxLat) / 2) * DEG_TO_RAD);
  const spanX = Math.max((maxLng - minLng) * lngScale, 1e-6);
  const spanY = Math.max(maxLat - minLat, 1e-6);
  const innerWidth = Math.max(viewport.width - viewport.padding * 2, 1);
  const innerHeight = Math.max(viewport.height - viewport.padding * 2, 1);
  const scale = Math.min(innerWidth / spanX, innerHeight / spanY);
  const offsetX = viewport.padding + (innerWidth - spanX * scale) / 2;
  const offsetY = viewport.padding + (innerHeight - spanY * scale) / 2;
  const single = items.length === 1 || (maxLat === minLat && maxLng === minLng);
  return items.map((item, index) => {
    const point = points[index] ?? { latitude: minLat, longitude: minLng };
    if (single) return { item, x: viewport.width / 2, y: viewport.height / 2 };
    return {
      item,
      x: offsetX + (point.longitude - minLng) * lngScale * scale,
      // Screen y grows downwards while latitude grows northwards.
      y: offsetY + (maxLat - point.latitude) * scale,
    };
  });
}

/**
 * Groups projected points whose grid cell (of `cellSize` pixels) matches; a cluster sits at the
 * centroid of its members. Output is sorted by key so renders are stable.
 */
export function clusterPoints<T>(
  points: readonly ProjectedPoint<T>[],
  cellSize: number,
  keyOf: (item: T) => string,
): MapCluster<T>[] {
  const size = Math.max(cellSize, 1);
  const cells = new Map<string, ProjectedPoint<T>[]>();
  for (const point of points) {
    const cell = `${Math.floor(point.x / size)}:${Math.floor(point.y / size)}`;
    const members = cells.get(cell);
    if (members) members.push(point);
    else cells.set(cell, [point]);
  }
  return [...cells.values()]
    .map((members) => {
      const keys = members.map((member) => keyOf(member.item)).sort();
      return {
        key: keys[0] ?? '',
        x: members.reduce((sum, member) => sum + member.x, 0) / members.length,
        y: members.reduce((sum, member) => sum + member.y, 0) / members.length,
        items: members.map((member) => member.item),
      };
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** Bubble radius for a cluster: grows with the square root of its size, within bounds. */
export function clusterRadius(count: number, min = 10, max = 28): number {
  return Math.min(max, min + Math.sqrt(Math.max(count, 1) - 1) * 4);
}
