import {
  Activity,
  Award,
  Bell,
  Building,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Eye,
  FileDown,
  Flag,
  FolderTree,
  Heart,
  House,
  Inbox,
  LayoutDashboard,
  MessageSquareText,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Star,
  Ticket,
  Trophy,
  Webhook,
} from 'lucide-react';
import { type Messages } from '@/i18n/messages';
import { isKnownSegmentPath } from './access';
import { type NavGroup, type NavItem } from './types';

/**
 * Navigation of the customer account, the accountant workspace, the admin console and the public
 * site. Same shape and conventions as `dashboard.ts`; labels live under `nav.<area>.items.<key>`.
 */
type Nav = Messages['nav'];
export type AccountItemKey = keyof Nav['account']['items'];
export type AccountantItemKey = keyof Nav['accountant']['items'];
export type AdminGroupKey = keyof Nav['admin']['groups'];
export type AdminItemKey = keyof Nav['admin']['items'];
export type PublicItemKey = keyof Nav['public']['items'];

export const ACCOUNT_NAV: readonly NavItem<AccountItemKey>[] = [
  { key: 'overview', segment: null, icon: House },
  { key: 'wallet', segment: 'wallet', icon: Ticket, keywords: ['vouchers', 'coupons'] },
  { key: 'purchases', segment: 'purchases', icon: Receipt, keywords: ['invoices', 'orders'] },
  { key: 'draws', segment: 'draws', icon: Trophy, keywords: ['lucky draw', 'prizes'] },
  { key: 'loyalty', segment: 'loyalty', icon: Award, keywords: ['points', 'tier'] },
  { key: 'following', segment: 'following', icon: Heart },
  { key: 'claims', segment: 'claims', icon: ClipboardCheck },
  { key: 'reviews', segment: 'reviews', icon: Star },
  { key: 'notifications', segment: 'notifications', icon: Bell },
  { key: 'settings', segment: 'settings', icon: Settings, keywords: ['profile', 'privacy'] },
];

export const ACCOUNTANT_NAV: readonly NavItem<AccountantItemKey>[] = [
  { key: 'clients', segment: null, icon: Building, keywords: ['practice'] },
  { key: 'queries', segment: 'queries', icon: MessageSquareText },
  { key: 'requests', segment: 'requests', icon: ClipboardList, keywords: ['documents'] },
  { key: 'exports', segment: 'exports', icon: FileDown },
];

export const ADMIN_NAV: readonly NavGroup<AdminGroupKey, AdminItemKey>[] = [
  {
    key: 'platform',
    items: [
      { key: 'overview', segment: null, icon: LayoutDashboard, keywords: ['mrr', 'gmv'] },
      { key: 'businesses', segment: 'businesses', icon: Building },
      { key: 'verification', segment: 'verification', icon: ShieldCheck },
      { key: 'plans', segment: 'plans', icon: CreditCard },
      { key: 'categories', segment: 'categories', icon: FolderTree },
      { key: 'settings', segment: 'settings', icon: Settings },
    ],
  },
  {
    key: 'trust',
    items: [
      { key: 'moderation', segment: 'moderation', icon: Flag },
      { key: 'fraud', segment: 'fraud', icon: ShieldAlert, keywords: ['risk', 'blocklist'] },
      { key: 'impersonate', segment: 'impersonate', icon: Eye, keywords: ['view as'] },
    ],
  },
  {
    key: 'operations',
    items: [
      { key: 'health', segment: 'health', icon: Activity, keywords: ['queue', 'outbox'] },
      { key: 'jobs', segment: 'jobs', icon: Inbox, keywords: ['cron'] },
      { key: 'webhooks', segment: 'webhooks', icon: Webhook, keywords: ['payments'] },
    ],
  },
];

export const ADMIN_ITEMS: readonly NavItem<AdminItemKey>[] = ADMIN_NAV.flatMap(
  (group) => group.items,
);

/** A root-level public link; `href` is absolute because these pages live at the site root. */
export interface PublicLink<TKey extends string> {
  readonly key: TKey;
  readonly href: string;
}

export const PUBLIC_NAV: readonly PublicLink<PublicItemKey>[] = [
  { key: 'businesses', href: '/businesses' },
  { key: 'winners', href: '/winners' },
  { key: 'pricing', href: '/pricing' },
  { key: 'claim', href: '/claim' },
];

type FooterLinkKey<C extends 'discover' | 'business'> = Exclude<keyof Nav['footer'][C], 'title'>;

/** Footer columns; labels live under `nav.footer.<column>.<key>`. */
export const FOOTER_NAV: {
  readonly discover: readonly PublicLink<FooterLinkKey<'discover'>>[];
  readonly business: readonly PublicLink<FooterLinkKey<'business'>>[];
} = {
  discover: [
    { key: 'businesses', href: '/businesses' },
    { key: 'winners', href: '/winners' },
    { key: 'claim', href: '/claim' },
  ],
  business: [
    { key: 'pricing', href: '/pricing' },
    { key: 'dashboard', href: '/app' },
    { key: 'design', href: '/design' },
  ],
};

export function isKnownAccountPath(segments: readonly string[]): boolean {
  return isKnownSegmentPath(ACCOUNT_NAV, segments);
}

export function isKnownAccountantPath(segments: readonly string[]): boolean {
  return isKnownSegmentPath(ACCOUNTANT_NAV, segments);
}

export function isKnownAdminPath(segments: readonly string[]): boolean {
  return isKnownSegmentPath(ADMIN_ITEMS, segments);
}

/** Root-level public pages that the public catch-all answers with "coming in this build". */
export function isKnownPublicPath(segments: readonly string[]): boolean {
  const path = `/${segments.join('/')}`;
  const hrefs = new Set([
    ...PUBLIC_NAV.map((link) => link.href),
    ...FOOTER_NAV.discover.map((link) => link.href),
    ...FOOTER_NAV.business.map((link) => link.href),
  ]);
  return hrefs.has(path);
}
