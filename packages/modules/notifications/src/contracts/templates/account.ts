import { IsoDateTimeSchema } from '@pravah/events';
import { z } from 'zod';
import { deepLinks } from '../../domain/deep-links';
import { defineTemplate } from '../../domain/templates';
import { formatDateTime } from '../../domain/time';
import { IdParam, NonEmptyString, params, t } from './shared';

export const MemberInvitedParams = z.object({
  organizationId: IdParam,
  organizationName: NonEmptyString,
  roleName: NonEmptyString,
  invitedByName: NonEmptyString.nullable(),
  /** Accept link: an app path (`/invite/<token>`) or an absolute URL. */
  inviteUrl: NonEmptyString,
});

export const memberInvited = defineTemplate('member.invited', 1, {
  category: 'team',
  channels: ['push', 'in_app', 'email'],
  params: params(MemberInvitedParams),
  render: (p, locale) => {
    const by = p.invitedByName
      ? t(locale, {
          'en-IN': `${p.invitedByName} invited you`,
          'hi-IN': `${p.invitedByName} ने आपको बुलाया है`,
        })
      : t(locale, { 'en-IN': 'You are invited', 'hi-IN': 'आपको बुलाया गया है' });
    return {
      title: t(locale, {
        'en-IN': `Join ${p.organizationName} on Pravah`,
        'hi-IN': `Pravah पर ${p.organizationName} से जुड़ें`,
      }),
      body: t(locale, {
        'en-IN': `${by} to join ${p.organizationName} as ${p.roleName}. Open the invite to accept.`,
        'hi-IN': `${by} ${p.organizationName} में ${p.roleName} के रूप में जुड़ने के लिए। स्वीकार करने के लिए इनवाइट खोलें।`,
      }),
      deepLink: p.inviteUrl,
      data: { organizationId: p.organizationId, inviteUrl: p.inviteUrl },
    };
  },
});

export const LoginNewDeviceParams = z.object({
  deviceLabel: NonEmptyString.nullable(),
  ipAddress: NonEmptyString.nullable(),
  at: IsoDateTimeSchema,
});

/** Security alerts ignore quiet hours and never wait for a digest. */
export const loginNewDevice = defineTemplate('login.new_device', 1, {
  category: 'security',
  channels: ['push', 'in_app', 'email'],
  priority: 'high',
  params: params(LoginNewDeviceParams),
  render: (p, locale, options) => {
    const device = p.deviceLabel ?? t(locale, { 'en-IN': 'a new device', 'hi-IN': 'एक नए डिवाइस' });
    const when = formatDateTime(new Date(p.at), locale, options?.timezone);
    const ip = p.ipAddress ? ` (IP ${p.ipAddress})` : '';
    return {
      title: t(locale, {
        'en-IN': 'New sign-in to your account',
        'hi-IN': 'आपके खाते में नया साइन-इन',
      }),
      body: t(locale, {
        'en-IN': `Your account was used on ${device} at ${when}${ip}. Not you? Secure your account now.`,
        'hi-IN': `आपका खाता ${when} पर ${device} से इस्तेमाल हुआ${ip}। आप नहीं थे? अभी अपना खाता सुरक्षित करें।`,
      }),
      deepLink: deepLinks.security(),
      data: { at: p.at, deviceLabel: p.deviceLabel },
    };
  },
});
