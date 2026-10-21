'use client';

import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { animate, m, useMotionValue, useReducedMotion } from 'motion/react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';

export interface SpinWheelSegment {
  id: string;
  label: string;
  /** CSS color; defaults alternate between chart tokens. */
  color?: string | undefined;
  textColor?: string | undefined;
}

export interface SpinWheelLabels {
  wheel: string;
  spin: string;
  spinning: string;
  landed: (label: string) => string;
}

const DEFAULT_LABELS: SpinWheelLabels = {
  wheel: 'Prize wheel',
  spin: 'Spin the wheel',
  spinning: 'Spinning…',
  landed: (label) => `Landed on ${label}`,
};

export interface SpinWheelProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  segments: readonly SpinWheelSegment[];
  /**
   * The server-decided winning index. Setting it (or changing it) starts a spin; the wheel always
   * settles on that segment, so the outcome is never decided on the client.
   */
  targetIndex: number | null;
  /** Change this (e.g. the draw id) to spin again even when the same index wins twice. */
  spinKey?: string | number | undefined;
  onSettled?: ((index: number, segment: SpinWheelSegment) => void) | undefined;
  /** Full turns before settling. */
  turns?: number | undefined;
  /** Seconds. */
  duration?: number | undefined;
  size?: number | undefined;
  /** Rendered in the hub (logo, "Spin" button). */
  center?: ReactNode;
  labels?: Partial<SpinWheelLabels> | undefined;
}

const DEFAULT_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

function polar(cx: number, cy: number, r: number, angleDeg: number): [number, number] {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function segmentPath(cx: number, cy: number, r: number, start: number, end: number): string {
  const [sx, sy] = polar(cx, cy, r, start);
  const [ex, ey] = polar(cx, cy, r, end);
  const large = end - start > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${sx} ${sy} A ${r} ${r} 0 ${large} 1 ${ex} ${ey} Z`;
}

/** Degrees the wheel must rotate so `index` sits under the pointer at 12 o'clock. */
export function rotationForIndex(
  index: number,
  count: number,
  turns: number,
  currentDeg: number,
): number {
  const slice = 360 / count;
  const centerOfSegment = index * slice + slice / 2;
  const base = 360 - centerOfSegment;
  const normalizedCurrent = ((currentDeg % 360) + 360) % 360;
  const delta = (((base - normalizedCurrent) % 360) + 360) % 360;
  return currentDeg + turns * 360 + delta;
}

/**
 * SVG wheel with natural deceleration to a server-chosen segment. Reduced motion settles
 * instantly. The result is announced with `aria-live`.
 */
export const SpinWheel = forwardRef<HTMLDivElement, SpinWheelProps>(
  (
    {
      segments,
      targetIndex,
      spinKey,
      onSettled,
      turns = 5,
      duration = 5,
      size = 320,
      center,
      labels: labelOverrides,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const reduced = useReducedMotion() ?? false;
    const rotation = useMotionValue(0);
    const titleId = useId();
    const latest = useRef({ onSettled, segments });
    const [settled, setSettled] = useState<{ key: string; index: number } | null>(null);
    const runKey = targetIndex === null ? null : `${String(spinKey ?? '')}:${targetIndex}`;
    const spinning = runKey !== null && settled?.key !== runKey;

    useEffect(() => {
      latest.current = { onSettled, segments };
    });

    useEffect(() => {
      if (runKey === null || targetIndex === null || segments.length === 0) return undefined;
      const index = Math.max(0, Math.min(segments.length - 1, targetIndex));
      const target = rotationForIndex(index, segments.length, reduced ? 0 : turns, rotation.get());
      const controls = animate(rotation, target, {
        duration: reduced ? 0 : duration,
        ease: [0.12, 0.8, 0.12, 1],
        onComplete: () => {
          setSettled({ key: runKey, index });
          const segment = latest.current.segments[index];
          if (segment) latest.current.onSettled?.(index, segment);
        },
      });
      return () => controls.stop();
    }, [runKey, targetIndex, segments.length, turns, duration, reduced, rotation]);

    const count = segments.length;
    const slice = count === 0 ? 360 : 360 / count;
    const radius = 100;
    const center2 = 110;
    const settledLabel = settled === null ? null : (segments[settled.index]?.label ?? null);

    return (
      <div
        ref={ref}
        className={cn('relative inline-flex flex-col items-center gap-3', className)}
        style={{ width: size }}
        {...props}
      >
        <span
          aria-hidden="true"
          className="absolute top-0 left-1/2 z-20 -translate-x-1/2 -translate-y-1/3 drop-shadow-md"
        >
          <svg width="28" height="36" viewBox="0 0 28 36">
            <path d="M14 36 L0 8 Q14 -6 28 8 Z" fill="var(--foreground)" />
            <circle cx="14" cy="10" r="4" fill="var(--background)" />
          </svg>
        </span>
        <m.div
          className="relative size-full rounded-full shadow-xl"
          style={{ rotate: rotation, width: size, height: size }}
        >
          <svg
            viewBox="0 0 220 220"
            width="100%"
            height="100%"
            role="img"
            aria-labelledby={titleId}
            className="block"
          >
            <title id={titleId}>{labels.wheel}</title>
            <circle
              cx={center2}
              cy={center2}
              r={radius + 8}
              fill="var(--card)"
              stroke="var(--border)"
              strokeWidth="2"
            />
            {segments.map((segment, index) => {
              const start = index * slice;
              const end = start + slice;
              const [lx, ly] = polar(center2, center2, radius * 0.66, start + slice / 2);
              return (
                <g key={segment.id}>
                  <path
                    d={segmentPath(center2, center2, radius, start, end)}
                    fill={segment.color ?? DEFAULT_COLORS[index % DEFAULT_COLORS.length]}
                    stroke="var(--card)"
                    strokeWidth="2"
                  />
                  <text
                    x={lx}
                    y={ly}
                    fill={segment.textColor ?? 'var(--color-stone-0)'}
                    fontSize={count > 8 ? 8 : 10}
                    fontWeight={700}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    transform={`rotate(${start + slice / 2} ${lx} ${ly})`}
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {segment.label}
                  </text>
                </g>
              );
            })}
            <circle
              cx={center2}
              cy={center2}
              r={22}
              fill="var(--card)"
              stroke="var(--border)"
              strokeWidth="2"
            />
          </svg>
        </m.div>
        {center ? (
          <div
            className="pointer-events-auto absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
            style={{ marginTop: -22 }}
          >
            {center}
          </div>
        ) : null}
        <span className="sr-only" aria-live="assertive">
          {spinning ? labels.spinning : settledLabel ? labels.landed(settledLabel) : ''}
        </span>
      </div>
    );
  },
);
SpinWheel.displayName = 'SpinWheel';
