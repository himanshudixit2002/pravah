'use client';

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { m, useReducedMotion } from 'motion/react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { springs } from './presets';

export interface ScratchCardLabels {
  instruction: string;
  reveal: string;
  revealed: string;
  progress: (percent: number) => string;
}

const DEFAULT_LABELS: ScratchCardLabels = {
  instruction: 'Scratch to reveal your prize',
  reveal: 'Reveal prize',
  revealed: 'Prize revealed',
  progress: (percent) => `${percent}% scratched`,
};

export interface ScratchCardProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onProgress'
> {
  /** What is underneath (prize, "better luck next time", confetti trigger). */
  children: ReactNode;
  /** Fraction (0..1) scratched before the whole cover clears. */
  threshold?: number | undefined;
  /** Brush radius in CSS pixels. */
  brushSize?: number | undefined;
  /** Hex colors for the metallic cover; tokens cannot be read inside canvas. */
  coverColors?: readonly [string, string] | undefined;
  coverLabel?: ReactNode;
  /** Controlled reveal (e.g. the server already knows it was played). */
  revealed?: boolean | undefined;
  onRevealed?: (() => void) | undefined;
  onProgress?: ((fraction: number) => void) | undefined;
  disabled?: boolean | undefined;
  labels?: Partial<ScratchCardLabels> | undefined;
}

const DEFAULT_COVER: readonly [string, string] = ['#d6d3d1', '#a8a29e'];
const SAMPLE_STEP = 8;

/**
 * Canvas scratch-off driven by pointer events (mouse, touch, pen). Past `threshold` the cover
 * fades away. Keyboard and assistive-technology users get a "Reveal" button that does the same.
 */
export const ScratchCard = forwardRef<HTMLDivElement, ScratchCardProps>(
  (
    {
      children,
      threshold = 0.55,
      brushSize = 24,
      coverColors = DEFAULT_COVER,
      coverLabel,
      revealed,
      onRevealed,
      onProgress,
      disabled,
      labels: labelOverrides,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const reduced = useReducedMotion() ?? false;
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const drawing = useRef(false);
    const lastPoint = useRef<{ x: number; y: number } | null>(null);
    const [internalRevealed, setInternalRevealed] = useState(false);
    const [progress, setProgress] = useState(0);
    const [canvasReady, setCanvasReady] = useState(false);
    const isRevealed = revealed ?? internalRevealed;
    const prizeId = useId();

    const reveal = useCallback(() => {
      if (isRevealed) return;
      if (revealed === undefined) setInternalRevealed(true);
      onRevealed?.();
    }, [isRevealed, revealed, onRevealed]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return undefined;
      const paint = () => {
        const rect = canvas.getBoundingClientRect();
        const scale = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.floor(rect.width * scale));
        canvas.height = Math.max(1, Math.floor(rect.height * scale));
        const context = canvas.getContext('2d');
        if (!context) return false;
        context.setTransform(scale, 0, 0, scale, 0, 0);
        const gradient = context.createLinearGradient(0, 0, rect.width, rect.height);
        gradient.addColorStop(0, coverColors[0]);
        gradient.addColorStop(0.5, coverColors[1]);
        gradient.addColorStop(1, coverColors[0]);
        context.fillStyle = gradient;
        context.fillRect(0, 0, rect.width, rect.height);
        return true;
      };
      const ready = paint();
      const frame = requestAnimationFrame(() => setCanvasReady(ready));
      const observer =
        typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => paint());
      observer?.observe(canvas);
      return () => {
        cancelAnimationFrame(frame);
        observer?.disconnect();
      };
    }, [coverColors]);

    const measure = () => {
      const canvas = canvasRef.current;
      const context = canvas?.getContext('2d');
      if (!canvas || !context) return 0;
      const { width, height } = canvas;
      const { data } = context.getImageData(0, 0, width, height);
      let cleared = 0;
      let total = 0;
      for (let y = 0; y < height; y += SAMPLE_STEP) {
        for (let x = 0; x < width; x += SAMPLE_STEP) {
          total += 1;
          if ((data[(y * width + x) * 4 + 3] ?? 255) < 128) cleared += 1;
        }
      }
      return total === 0 ? 0 : cleared / total;
    };

    const scratchAt = (event: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      const context = canvas?.getContext('2d');
      if (!canvas || !context) return;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      context.globalCompositeOperation = 'destination-out';
      context.lineCap = 'round';
      context.lineJoin = 'round';
      context.lineWidth = brushSize;
      context.beginPath();
      const last = lastPoint.current;
      if (last) {
        context.moveTo(last.x, last.y);
        context.lineTo(x, y);
        context.stroke();
      }
      context.arc(x, y, brushSize / 2, 0, Math.PI * 2);
      context.fill();
      lastPoint.current = { x, y };
    };

    const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
      if (disabled || isRevealed) return;
      drawing.current = true;
      lastPoint.current = null;
      event.currentTarget.setPointerCapture(event.pointerId);
      scratchAt(event);
    };

    const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
      if (!drawing.current) return;
      scratchAt(event);
    };

    const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
      if (!drawing.current) return;
      drawing.current = false;
      lastPoint.current = null;
      event.currentTarget.releasePointerCapture(event.pointerId);
      const fraction = measure();
      const percent = Math.round(fraction * 100);
      setProgress(percent);
      onProgress?.(fraction);
      if (fraction >= threshold) reveal();
    };

    return (
      <div ref={ref} className={cn('relative w-full max-w-sm', className)} {...props}>
        <div className="border-border bg-card relative aspect-[1.4/1] w-full overflow-hidden rounded-2xl border shadow-lg">
          <div
            id={prizeId}
            className="absolute inset-0 flex items-center justify-center p-6"
            aria-hidden={!isRevealed}
            inert={!isRevealed}
          >
            {children}
          </div>
          <m.div
            className="absolute inset-0"
            initial={false}
            animate={{ opacity: isRevealed ? 0 : 1, scale: isRevealed ? 1.04 : 1 }}
            transition={reduced ? { duration: 0 } : springs.gentle}
            style={{ pointerEvents: isRevealed ? 'none' : 'auto' }}
          >
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={labels.instruction}
              className={cn(
                'size-full touch-none select-none',
                disabled ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing',
                !canvasReady && 'bg-stone-300',
              )}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-center text-stone-800">
              {coverLabel ?? (
                <span className="text-sm font-semibold tracking-wide uppercase">
                  {labels.instruction}
                </span>
              )}
            </div>
          </m.div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-muted-foreground text-xs" aria-live="polite">
            {isRevealed ? labels.revealed : progress > 0 ? labels.progress(progress) : ''}
          </span>
          {!isRevealed ? (
            <button
              type="button"
              disabled={disabled}
              onClick={reveal}
              aria-controls={prizeId}
              className={cn(
                'text-primary inline-flex h-9 min-h-9 items-center justify-center rounded-md px-3 text-xs font-medium',
                'duration-fast hover:bg-primary/10 transition-colors',
                'focus-visible:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                'disabled:pointer-events-none disabled:opacity-50',
              )}
            >
              {labels.reveal}
            </button>
          ) : null}
        </div>
      </div>
    );
  },
);
ScratchCard.displayName = 'ScratchCard';
