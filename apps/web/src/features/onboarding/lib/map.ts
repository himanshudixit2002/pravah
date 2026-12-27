/**
 * Geometry of the `MapPreview` pin picker: a small square of the map around an anchor point, drawn
 * as an SVG grid. Clicks and arrow keys move the pin inside it. A real tile map is a
 * designed-later provider (the later-map-provider item, tagged in `map-preview.tsx`).
 */
export interface Coordinates {
  readonly latitude: number;
  readonly longitude: number;
}

export interface Viewport {
  readonly north: number;
  readonly south: number;
  readonly east: number;
  readonly west: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** About 2.2 km north to south: a neighbourhood, enough to place a shop by eye. */
export const MAP_SPAN_DEGREES = 0.02;
/** One arrow-key press: about 55 m. */
export const NUDGE_DEGREES = 0.0005;
/** Where the empty map centres before any location is known. */
export const INDIA_CENTER: Coordinates = { latitude: 20.5937, longitude: 78.9629 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Six decimals (about 10 cm) is more than a shop needs and keeps values tidy. */
export function roundCoordinate(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

export function viewportAround(center: Coordinates, span: number = MAP_SPAN_DEGREES): Viewport {
  const half = span / 2;
  return {
    north: clamp(center.latitude + half, -90, 90),
    south: clamp(center.latitude - half, -90, 90),
    east: clamp(center.longitude + half, -180, 180),
    west: clamp(center.longitude - half, -180, 180),
  };
}

/** Where a coordinate sits in the drawing (north up). */
export function toPoint(coords: Coordinates, viewport: Viewport, size: Size) {
  const x = ((coords.longitude - viewport.west) / (viewport.east - viewport.west)) * size.width;
  const y = ((viewport.north - coords.latitude) / (viewport.north - viewport.south)) * size.height;
  return { x: clamp(x, 0, size.width), y: clamp(y, 0, size.height) };
}

/** The coordinate under a point of the drawing. */
export function toCoordinates(
  point: { readonly x: number; readonly y: number },
  viewport: Viewport,
  size: Size,
): Coordinates {
  const x = clamp(point.x, 0, size.width) / size.width;
  const y = clamp(point.y, 0, size.height) / size.height;
  return {
    latitude: roundCoordinate(viewport.north - y * (viewport.north - viewport.south)),
    longitude: roundCoordinate(viewport.west + x * (viewport.east - viewport.west)),
  };
}

export type NudgeDirection = 'up' | 'down' | 'left' | 'right';

export function nudge(
  coords: Coordinates,
  direction: NudgeDirection,
  step: number = NUDGE_DEGREES,
): Coordinates {
  const latitude =
    direction === 'up'
      ? coords.latitude + step
      : direction === 'down'
        ? coords.latitude - step
        : coords.latitude;
  const longitude =
    direction === 'right'
      ? coords.longitude + step
      : direction === 'left'
        ? coords.longitude - step
        : coords.longitude;
  return {
    latitude: roundCoordinate(clamp(latitude, -90, 90)),
    longitude: roundCoordinate(clamp(longitude, -180, 180)),
  };
}

const ARROW_DIRECTIONS: Readonly<Record<string, NudgeDirection>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

export function directionOfKey(key: string): NudgeDirection | null {
  return ARROW_DIRECTIONS[key] ?? null;
}
