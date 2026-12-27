/**
 * Collections ("New arrivals", "Festive specials") are visible on the storefront inside an optional
 * window. The list and the product editor describe each one by where "now" falls in that window.
 */
export interface CollectionOption {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly description: string | null;
  readonly visibleFrom: string | null;
  readonly visibleUntil: string | null;
  readonly isVisible: boolean;
  readonly isFeatured: boolean;
  readonly productIds: readonly string[];
  readonly version: number;
}

export type WindowState = 'always' | 'live' | 'scheduled' | 'ended';

/** `now` comes from the server render, so the client never reads the clock while rendering. */
export function windowState(
  window: Pick<CollectionOption, 'visibleFrom' | 'visibleUntil'>,
  now: string,
): WindowState {
  const at = Date.parse(now);
  const from = window.visibleFrom === null ? null : Date.parse(window.visibleFrom);
  const until = window.visibleUntil === null ? null : Date.parse(window.visibleUntil);
  if (from !== null && at < from) return 'scheduled';
  if (until !== null && at >= until) return 'ended';
  return from === null && until === null ? 'always' : 'live';
}
