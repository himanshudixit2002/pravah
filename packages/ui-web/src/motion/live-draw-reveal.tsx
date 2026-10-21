'use client';

import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { springs, transitions } from './presets';

export interface DrawWinner {
  id: string;
  name: string;
  /** Prize name or rank line. */
  prize?: string | undefined;
  avatar?: ReactNode;
}

export interface LiveDrawRevealLabels {
  countdown: string;
  revealing: string;
  winnersAnnounced: (count: number) => string;
  winner: (rank: number) => string;
}

const DEFAULT_LABELS: LiveDrawRevealLabels = {
  countdown: 'Drawing winners in',
  revealing: 'And the winners are…',
  winnersAnnounced: (count) => `${count} winners announced`,
  winner: (rank) => `Winner ${rank}`,
};

export interface LiveDrawRevealProps extends HTMLAttributes<HTMLDivElement> {
  winners: readonly DrawWinner[];
  /** Seconds to count down before names appear. */
  countdownSeconds?: number | undefined;
  /** Seconds between each winner reveal. */
  intervalSeconds?: number | undefined;
  /** Start the sequence; set when the server confirms the draw ran. */
  start: boolean;
  /** Called once all winners are visible: fire confetti, play sound, etc. */
  onCelebrate?: (() => void) | undefined;
  onRevealWinner?: ((winner: DrawWinner, rank: number) => void) | undefined;
  labels?: Partial<LiveDrawRevealLabels> | undefined;
}

type Phase = 'idle' | 'countdown' | 'revealing' | 'done';

/** Countdown → one-by-one name reveal → celebration hook. Reduced motion shows everything at once. */
export const LiveDrawReveal = forwardRef<HTMLDivElement, LiveDrawRevealProps>(
  (
    {
      winners,
      countdownSeconds = 3,
      intervalSeconds = 1.2,
      start,
      onCelebrate,
      onRevealWinner,
      labels: labelOverrides,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const reduced = useReducedMotion() ?? false;
    const [phase, setPhase] = useState<Phase>('idle');
    const [count, setCount] = useState(countdownSeconds);
    const [revealed, setRevealed] = useState(0);
    const callbacks = useRef({ onCelebrate, onRevealWinner, winners });

    useEffect(() => {
      callbacks.current = { onCelebrate, onRevealWinner, winners };
    });

    useEffect(() => {
      if (!start) return undefined;
      const timers: ReturnType<typeof setTimeout>[] = [];
      const schedule = (fn: () => void, delayMs: number) => {
        timers.push(setTimeout(fn, reduced ? 0 : delayMs));
      };
      const total = callbacks.current.winners.length;
      schedule(() => {
        setPhase('countdown');
        setCount(countdownSeconds);
      }, 0);
      for (let i = 1; i <= countdownSeconds; i += 1) {
        schedule(() => setCount(countdownSeconds - i), i * 1000);
      }
      const revealStart = countdownSeconds * 1000;
      schedule(() => setPhase('revealing'), revealStart);
      for (let i = 1; i <= total; i += 1) {
        schedule(
          () => {
            setRevealed(i);
            const winner = callbacks.current.winners[i - 1];
            if (winner) callbacks.current.onRevealWinner?.(winner, i);
          },
          revealStart + i * intervalSeconds * 1000,
        );
      }
      schedule(
        () => {
          setPhase('done');
          callbacks.current.onCelebrate?.();
        },
        revealStart + (total + 1) * intervalSeconds * 1000,
      );
      return () => timers.forEach(clearTimeout);
    }, [start, countdownSeconds, intervalSeconds, reduced]);

    return (
      <div
        ref={ref}
        className={cn('flex w-full flex-col items-center gap-6 text-center', className)}
        aria-live="polite"
        {...props}
      >
        <AnimatePresence mode="wait">
          {phase === 'countdown' ? (
            <m.div
              key="countdown"
              className="flex flex-col items-center gap-2"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={transitions.base}
            >
              <p className="text-muted-foreground text-sm font-medium tracking-wide uppercase">
                {labels.countdown}
              </p>
              <AnimatePresence mode="popLayout" initial={false}>
                <m.span
                  key={count}
                  className="font-display text-primary text-7xl font-extrabold tracking-tight tabular-nums"
                  initial={reduced ? false : { opacity: 0, scale: 0.6 }}
                  animate={{ opacity: 1, scale: 1 }}
                  {...(reduced ? {} : { exit: { opacity: 0, scale: 1.3 } })}
                  transition={springs.bouncy}
                >
                  {count}
                </m.span>
              </AnimatePresence>
            </m.div>
          ) : null}
        </AnimatePresence>
        {phase === 'revealing' || phase === 'done' ? (
          <div className="flex w-full max-w-md flex-col gap-3">
            <p className="font-display text-xl font-semibold text-foreground">
              {phase === 'done' ? labels.winnersAnnounced(winners.length) : labels.revealing}
            </p>
            <ol className="flex flex-col gap-2">
              <AnimatePresence initial={!reduced}>
                {winners.slice(0, revealed).map((winner, index) => (
                  <m.li
                    key={winner.id}
                    layout={!reduced}
                    initial={reduced ? false : { opacity: 0, y: 16, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={springs.snappy}
                    className={cn(
                      'border-border bg-card flex items-center gap-3 rounded-xl border p-3 text-left shadow-sm',
                      index === 0 && 'border-accent/60 shadow-glow',
                    )}
                  >
                    <span
                      className={cn(
                        'font-display flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                        index === 0
                          ? 'bg-accent text-accent-foreground'
                          : 'bg-primary/10 text-primary',
                      )}
                      aria-hidden="true"
                    >
                      {index + 1}
                    </span>
                    {winner.avatar}
                    <span className="min-w-0 flex-1">
                      <span className="sr-only">{labels.winner(index + 1)} </span>
                      <span className="block truncate font-semibold text-foreground">
                        {winner.name}
                      </span>
                      {winner.prize ? (
                        <span className="text-muted-foreground block truncate text-xs">
                          {winner.prize}
                        </span>
                      ) : null}
                    </span>
                  </m.li>
                ))}
              </AnimatePresence>
            </ol>
          </div>
        ) : null}
      </div>
    );
  },
);
LiveDrawReveal.displayName = 'LiveDrawReveal';
