'use client';

import { LiveDrawReveal } from '@pravah/ui-web/motion/live-draw-reveal';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { Countdown } from '../components/countdown';
import { type Loaded } from '../model/loaded';
import { drawPath } from '../model/paths';
import { type DrawPublicView } from '../model/types';

/** How often the page re-reads the draw while it waits (Realtime usually answers first). */
const POLL_MS = 5000;
const WAITING_STATUSES = new Set(['scheduled', 'committed', 'running']);

async function fetchDraw(drawId: string): Promise<DrawPublicView | null> {
  const response = await fetch(`${drawPath(drawId)}/status`, { headers: { accept: 'application/json' }, cache: 'no-store' });
  if (!response.ok) return null;
  const loaded = (await response.json()) as Loaded<DrawPublicView | null>;
  return loaded.status === 'ready' ? loaded.value : null;
}

async function celebrate(colors: readonly string[]): Promise<void> {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const { default: confetti } = await import('canvas-confetti');
  void confetti({ particleCount: 140, spread: 80, origin: { y: 0.6 }, colors: [...colors], disableForReducedMotion: true });
}

/**
 * The live draw (SPEC "Live draw event"): a countdown to the scheduled time, then, as soon as the
 * organiser runs the draw, the winners revealed one by one with confetti. The page learns about the
 * result through a Realtime subscription to the published proof, with polling as a fallback.
 */
export function LiveDraw({ initial, confettiColors }: { readonly initial: DrawPublicView; readonly confettiColors: readonly string[] }) {
  const t = useTranslations('public.draw');
  const [draw, setDraw] = useState(initial);
  const [polling, setPolling] = useState(false);
  const [countdownOver, setCountdownOver] = useState(false);
  const waiting = WAITING_STATUSES.has(draw.status);

  const refresh = useCallback(async () => {
    const next = await fetchDraw(initial.id);
    if (next) setDraw(next);
  }, [initial.id]);

  useEffect(() => {
    if (!waiting) return undefined;
    const client = getSupabaseBrowserClient();
    const channel = client
      .channel(`draw-proof-${initial.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'draw_proofs', filter: `draw_id=eq.${initial.id}` }, () => {
        void refresh();
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setPolling(true);
      });
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => {
      clearInterval(timer);
      void client.removeChannel(channel);
    };
  }, [waiting, initial.id, refresh]);

  const winners = draw.winners.map((winner) => ({
    id: String(winner.rank),
    name: winner.maskedName,
    prize: winner.prizeName,
  }));

  return (
    <div className="flex flex-col items-center gap-8 rounded-3xl border border-border bg-card px-4 py-10 text-center shadow-sm sm:px-10">
      {draw.status === 'cancelled' ? (
        <p className="text-base font-medium text-muted-foreground">{t('cancelled')}</p>
      ) : draw.status === 'completed' ? (
        <LiveDrawReveal
          winners={winners}
          start
          countdownSeconds={3}
          onCelebrate={() => void celebrate(confettiColors)}
          labels={{
            countdown: t('reveal.countdown'),
            revealing: t('reveal.revealing'),
            winnersAnnounced: (count) => t('reveal.announced', { count }),
            winner: (rank) => t('reveal.winner', { rank }),
          }}
        />
      ) : draw.scheduledAt && !countdownOver ? (
        <div className="space-y-3">
          <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">{t('startsIn')}</p>
          <Countdown
            target={draw.scheduledAt}
            variant="boxes"
            onExpire={() => {
              setCountdownOver(true);
              void refresh();
            }}
          />
        </div>
      ) : (
        <p role="status" className="text-base font-medium text-muted-foreground">
          {draw.scheduledAt ? t('waiting') : t('notScheduled')}
        </p>
      )}
      {polling && waiting ? <p className="text-xs text-muted-foreground">{t('polling')}</p> : null}
    </div>
  );
}
