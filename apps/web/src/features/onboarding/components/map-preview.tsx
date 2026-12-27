'use client';

import { MapPin } from 'lucide-react';
import { useId, type KeyboardEvent, type MouseEvent } from 'react';
import {
  INDIA_CENTER,
  directionOfKey,
  nudge,
  toCoordinates,
  toPoint,
  viewportAround,
  type Coordinates,
} from '../lib/map';

const SIZE = { width: 320, height: 200 } as const;
const GRID_STEP = 32;

export interface MapPreviewProps {
  /** The pin, or null when no location is set yet. */
  readonly value: Coordinates | null;
  /** What the drawing is centred on (re-centred when a location is typed or detected). */
  readonly anchor: Coordinates | null;
  readonly onChange: (next: Coordinates) => void;
  readonly label: string;
  readonly hint: string;
  /** Read out after each move, e.g. "Pin at 18.52, 73.85". */
  readonly describe: (coords: Coordinates) => string;
  readonly emptyText: string;
}

/**
 * A static, provider-free map preview: an SVG street grid around the anchor with the pin on it.
 * Clicking places the pin; arrow keys nudge it about 55 m. No tiles, no third-party requests.
 *
 * TODO(later-map-provider): render real map tiles through a `MapProvider` port (OpenStreetMap or
 * a commercial provider) once one is chosen; this component keeps the same props.
 */
export function MapPreview({
  value,
  anchor,
  onChange,
  label,
  hint,
  describe,
  emptyText,
}: MapPreviewProps) {
  const hintId = useId();
  const viewport = viewportAround(anchor ?? value ?? INDIA_CENTER);
  const pin = value ? toPoint(value, viewport, SIZE) : null;

  const place = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    const x = ((event.clientX - box.left) / box.width) * SIZE.width;
    const y = ((event.clientY - box.top) / box.height) * SIZE.height;
    onChange(toCoordinates({ x, y }, viewport, SIZE));
  };

  const move = (event: KeyboardEvent<SVGSVGElement>) => {
    const direction = directionOfKey(event.key);
    if (!direction) return;
    event.preventDefault();
    onChange(nudge(value ?? anchor ?? INDIA_CENTER, direction));
  };

  const columns = Array.from(
    { length: Math.floor(SIZE.width / GRID_STEP) },
    (_, i) => (i + 1) * GRID_STEP,
  );
  const rows = Array.from(
    { length: Math.floor(SIZE.height / GRID_STEP) },
    (_, i) => (i + 1) * GRID_STEP,
  );

  return (
    <div className="grid gap-2">
      <svg
        viewBox={`0 0 ${SIZE.width} ${SIZE.height}`}
        role="application"
        tabIndex={0}
        aria-label={label}
        aria-describedby={hintId}
        onClick={place}
        onKeyDown={move}
        className="aspect-[8/5] w-full cursor-crosshair rounded-lg border border-border bg-muted/40 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {columns.map((x) => (
          <line
            key={`c${x}`}
            x1={x}
            y1={0}
            x2={x}
            y2={SIZE.height}
            className="stroke-border"
            strokeWidth={1}
          />
        ))}
        {rows.map((y) => (
          <line
            key={`r${y}`}
            x1={0}
            y1={y}
            x2={SIZE.width}
            y2={y}
            className="stroke-border"
            strokeWidth={1}
          />
        ))}
        {/* Two "main roads" so the grid reads as a map at a glance. */}
        <line
          x1={0}
          y1={SIZE.height * 0.62}
          x2={SIZE.width}
          y2={SIZE.height * 0.38}
          className="stroke-muted-foreground/30"
          strokeWidth={6}
        />
        <line
          x1={SIZE.width * 0.35}
          y1={0}
          x2={SIZE.width * 0.45}
          y2={SIZE.height}
          className="stroke-muted-foreground/30"
          strokeWidth={4}
        />
        {pin ? (
          <g transform={`translate(${pin.x - 12} ${pin.y - 24})`} className="text-primary">
            <MapPin
              width={24}
              height={24}
              fill="currentColor"
              strokeWidth={1.5}
              className="stroke-background"
              aria-hidden="true"
            />
          </g>
        ) : null}
      </svg>
      <p id={hintId} className="text-xs text-muted-foreground">
        {hint}
      </p>
      <p aria-live="polite" className="text-xs font-medium tabular-nums">
        {value ? describe(value) : emptyText}
      </p>
    </div>
  );
}
