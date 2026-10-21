import { z } from 'zod';
import { deepLinks } from '../../domain/deep-links';
import { defineTemplate } from '../../domain/templates';
import { IdParam, NonEmptyString, params, t } from './shared';

export const AnnouncementPublishedParams = z.object({
  announcementId: IdParam,
  organizationId: IdParam,
  organizationName: NonEmptyString,
  title: NonEmptyString,
});

/** Consent and frequency caps are enforced by marketplace before the event is published. */
export const announcementPublished = defineTemplate('announcement.published', 1, {
  category: 'announcements',
  channels: ['push', 'in_app'],
  params: params(AnnouncementPublishedParams),
  render: (p, locale) => ({
    title: t(locale, {
      'en-IN': `New from ${p.organizationName}`,
      'hi-IN': `${p.organizationName} से नया`,
    }),
    body: p.title,
    deepLink: deepLinks.announcement(p.organizationId, p.announcementId),
    data: { announcementId: p.announcementId, organizationId: p.organizationId },
  }),
});
