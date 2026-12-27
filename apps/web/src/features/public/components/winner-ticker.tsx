'use client';

import { cn } from '@/lib/cn';
import { Button } from '@pravah/ui-web/components/button';
import { Pause, Play, Trophy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type CSSProperties } from 'react';
import { type WinnerView } from '../model/types';

/** Seconds per winner, so a long list scrolls at the same reading speed as a short one. */
const SECONDS_PER_ITEM = 5;
/** Transform-only keyframes, hoisted once into the document head by React (`href` dedupes). */
const KEYFRAMES = '@keyframes pravah-ticker{from{transform:translateX(0)}to{transform:translateX(-50%)}}';

function TickerItem({ winner }: { readonly winner: WinnerView }) {
  const t = useTranslations('public.home.ticker');
  return (
    <li className="flex shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm shadow-xs">
      <Trophy aria-hidden="true" className="size-4 text-accent" />
      <span className="font-medium text-foreground">{t('won', { name: winner.maskedName, prize: winner.prizeName })}</span>
      {winner.business ? <span className="text-muted-foreground">{t('at', { business: winner.business.name })}</span> : null}
    </li>
  );
}

/**
 * The home page's recent-winners marquee (SPEC: global winners feed). Moving content gets a pause
 * button (WCAG 2.2.2) and stops while hovered or focused; with reduced motion it is a static,
 * horizontally scrollable list.
 */
export function WinnerTicker({ winners, className }: { readonly winners: readonly WinnerView[]; readonly className?: string }) {
  const t = useTranslations('public.home.ticker');
  const [paused, setPaused] = useState(false);
  if (winners.length === 0) return null;
  const speed: CSSProperties & Record<'--ticker-duration', string> = {
    '--ticker-duration': `${Math.max(20, winners.length * SECONDS_PER_ITEM)}s`,
  };
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <style href="pravah-ticker-keyframes" precedence="default">
        {KEYFRAMES}
      </style>
      <div className="group/ticker relative min-w-0 flex-1 overflow-hidden motion-reduce:overflow-x-auto" style={speed}>
        <div
          className={cn(
            'flex w-max gap-3 motion-safe:animate-[pravah-ticker_var(--ticker-duration)_linear_infinite] group-focus-within/ticker:[animation-play-state:paused] group-hover/ticker:[animation-play-state:paused]',
            paused && '[animation-play-state:paused]',
          )}
        >
          <ul aria-label={t('label')} className="flex gap-3">
            {winners.map((winner) => (
              <TickerItem key={winner.id} winner={winner} />
            ))}
          </ul>
          <ul aria-hidden="true" className="flex gap-3 motion-reduce:hidden">
            {winners.map((winner) => (
              <TickerItem key={winner.id} winner={winner} />
            ))}
          </ul>
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-pressed={paused}
        aria-label={paused ? t('play') : t('pause')}
        onClick={() => setPaused((value) => !value)}
        className="motion-reduce:hidden"
      >
        {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
      </Button>
    </div>
  );
}
