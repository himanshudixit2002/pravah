import { IsoDateTimeSchema } from '@pravah/events';
import { z } from 'zod';
import { deepLinks } from '../../domain/deep-links';
import { defineTemplate } from '../../domain/templates';
import { formatDateTime } from '../../domain/time';
import { IdParam, NonEmptyString, params, t } from './shared';

export const DrawReminderParams = z.object({
  drawId: IdParam,
  organizationName: NonEmptyString,
  scheduledAt: IsoDateTimeSchema,
});

export const drawReminder = defineTemplate('draw.reminder', 1, {
  category: 'draws',
  channels: ['push', 'in_app'],
  params: params(DrawReminderParams),
  render: (p, locale, options) => {
    const when = formatDateTime(new Date(p.scheduledAt), locale, options?.timezone);
    return {
      title: t(locale, { 'en-IN': 'Lucky draw starting soon', 'hi-IN': 'लकी ड्रॉ जल्द शुरू होगा' }),
      body: t(locale, {
        'en-IN': `${p.organizationName}'s draw starts at ${when}. Watch it live!`,
        'hi-IN': `${p.organizationName} का ड्रॉ ${when} पर शुरू होगा। लाइव देखें!`,
      }),
      deepLink: deepLinks.draw(p.drawId),
      data: { drawId: p.drawId, scheduledAt: p.scheduledAt },
    };
  },
});

export const DrawCompletedParams = z.object({
  drawId: IdParam,
  organizationName: NonEmptyString,
});

export const drawCompleted = defineTemplate('draw.completed', 1, {
  category: 'draws',
  channels: ['push', 'in_app'],
  params: params(DrawCompletedParams),
  render: (p, locale) => ({
    title: t(locale, { 'en-IN': 'Draw results are out', 'hi-IN': 'ड्रॉ के नतीजे आ गए' }),
    body: t(locale, {
      'en-IN': `${p.organizationName}'s lucky draw is done. See who won.`,
      'hi-IN': `${p.organizationName} का लकी ड्रॉ पूरा हुआ। देखें कौन जीता।`,
    }),
    deepLink: deepLinks.draw(p.drawId),
    data: { drawId: p.drawId },
  }),
});

export const WinnerAnnouncedParams = z.object({
  drawId: IdParam,
  winnerId: IdParam,
  organizationName: NonEmptyString,
  prizeName: NonEmptyString,
  claimDeadline: IsoDateTimeSchema.nullable(),
});

export const winnerAnnounced = defineTemplate('winner.announced', 1, {
  category: 'draws',
  channels: ['push', 'in_app'],
  priority: 'high',
  params: params(WinnerAnnouncedParams),
  render: (p, locale, options) => {
    const deadline = p.claimDeadline
      ? t(locale, {
          'en-IN': ` Claim it by ${formatDateTime(new Date(p.claimDeadline), locale, options?.timezone)}.`,
          'hi-IN': ` ${formatDateTime(new Date(p.claimDeadline), locale, options?.timezone)} तक क्लेम करें।`,
        })
      : '';
    return {
      title: t(locale, {
        'en-IN': `You won ${p.prizeName}!`,
        'hi-IN': `आपने ${p.prizeName} जीता!`,
      }),
      body:
        t(locale, {
          'en-IN': `Congratulations! You are a winner in ${p.organizationName}'s lucky draw.`,
          'hi-IN': `बधाई हो! आप ${p.organizationName} के लकी ड्रॉ में विजेता हैं।`,
        }) + deadline,
      deepLink: deepLinks.winner(p.drawId, p.winnerId),
      data: { drawId: p.drawId, winnerId: p.winnerId },
    };
  },
});

export const PrizeClaimReminderParams = z.object({
  drawId: IdParam,
  winnerId: IdParam,
  organizationName: NonEmptyString,
  prizeName: NonEmptyString,
  claimDeadline: IsoDateTimeSchema,
});

export const prizeClaimReminder = defineTemplate('prize.claim_reminder', 1, {
  category: 'draws',
  channels: ['push', 'in_app'],
  params: params(PrizeClaimReminderParams),
  render: (p, locale, options) => {
    const deadline = formatDateTime(new Date(p.claimDeadline), locale, options?.timezone);
    return {
      title: t(locale, { 'en-IN': 'Claim your prize', 'hi-IN': 'अपना इनाम क्लेम करें' }),
      body: t(locale, {
        'en-IN': `Your ${p.prizeName} from ${p.organizationName} is waiting. Claim it before ${deadline}.`,
        'hi-IN': `${p.organizationName} से आपका ${p.prizeName} इंतज़ार कर रहा है। ${deadline} से पहले क्लेम करें।`,
      }),
      deepLink: deepLinks.winner(p.drawId, p.winnerId),
      data: { drawId: p.drawId, winnerId: p.winnerId, claimDeadline: p.claimDeadline },
    };
  },
});
