import { Button } from '@pravah/ui-web/components/button';
import { Globe, Mail, MessageCircle, Navigation, Phone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  directionsHref,
  formatAddress,
  mailtoHref,
  safeExternalUrl,
  telHref,
  whatsappHref,
} from '../model/contact-links';
import { type ContactView, type LocationView } from '../model/types';

/**
 * The storefront's contact row (SPEC: call, WhatsApp, directions), plus email and website when the
 * business publishes them. Each button is a plain link (`tel:`, `wa.me`, Google Maps), so it works
 * without JavaScript and opens the right app on phones. Buttons the business switched off or that
 * have no valid target are left out.
 */
export function ContactButtons({
  name,
  contact,
  primaryLocation,
}: {
  readonly name: string;
  readonly contact: ContactView;
  readonly primaryLocation: LocationView | null;
}) {
  const t = useTranslations('public.storefront.contact');
  const call = contact.showCall ? telHref(contact.phone ?? primaryLocation?.phone) : null;
  const whatsapp = contact.showWhatsapp ? whatsappHref(contact.whatsapp, t('whatsappMessage', { name })) : null;
  const directions =
    contact.showDirections && primaryLocation
      ? directionsHref({ location: primaryLocation.location, address: formatAddress(primaryLocation) })
      : null;
  const email = mailtoHref(contact.email);
  const website = safeExternalUrl(contact.website);
  const links = [
    { key: 'call', href: call, icon: <Phone />, label: t('call'), external: false },
    { key: 'whatsapp', href: whatsapp, icon: <MessageCircle />, label: t('whatsapp'), external: true },
    { key: 'directions', href: directions, icon: <Navigation />, label: t('directions'), external: true },
    { key: 'email', href: email, icon: <Mail />, label: t('email'), external: false },
    { key: 'website', href: website, icon: <Globe />, label: t('website'), external: true },
  ].filter((link): link is typeof link & { href: string } => link.href !== null);
  if (links.length === 0) return null;
  return (
    <ul aria-label={t('title')} className="flex flex-wrap gap-2">
      {links.map((link) => (
        <li key={link.key}>
          <Button asChild variant={link.key === 'call' ? 'default' : 'outline'} leadingIcon={link.icon}>
            <a href={link.href} {...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
              {link.label}
            </a>
          </Button>
        </li>
      ))}
    </ul>
  );
}
