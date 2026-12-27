import {
  Award,
  Banknote,
  BookPlus,
  Building,
  ChartColumn,
  ClipboardCheck,
  CreditCard,
  FilePlus,
  FileText,
  FileUp,
  FolderTree,
  Gift,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  Megaphone,
  Package,
  PackagePlus,
  Percent,
  Receipt,
  ReceiptText,
  ScanBarcode,
  ScrollText,
  Settings,
  Share2,
  ShoppingCart,
  Sparkles,
  Star,
  Store,
  Ticket,
  Trophy,
  Truck,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
  Warehouse,
} from 'lucide-react';
import type { SearchKind } from '@pravah/reporting';
import { type Messages } from '@/i18n/messages';
import { isKnownSegmentPath } from './access';
import { type NavGroup, type NavItem } from './types';

type DashboardMessages = Messages['nav']['dashboard'];
export type DashboardGroupKey = keyof DashboardMessages['groups'];
export type DashboardItemKey = keyof DashboardMessages['items'];
export type DashboardCreateKey = keyof DashboardMessages['create'];

/**
 * The business dashboard sidebar, grouped the way SPEC "Dashboard, reports..." describes the
 * product. Labels live in `messages/*.json` under `nav.dashboard.groups.<group>` and
 * `nav.dashboard.items.<key>`. Adding a page: add an item here (and its two messages); the sidebar,
 * the command palette and the "coming in this build" catch-all pick it up.
 */
export const DASHBOARD_NAV: readonly NavGroup<DashboardGroupKey, DashboardItemKey>[] = [
  {
    key: 'overview',
    items: [
      { key: 'home', segment: null, icon: LayoutDashboard, keywords: ['dashboard', 'kpi'] },
      {
        key: 'reports',
        segment: 'reports',
        icon: ChartColumn,
        permission: 'report.view',
        keywords: ['profit', 'loss', 'balance sheet', 'analytics'],
      },
    ],
  },
  {
    key: 'sales',
    items: [
      {
        key: 'invoices',
        segment: 'sales/invoices',
        icon: Receipt,
        permission: 'invoice.view',
        keywords: ['bill', 'gst invoice'],
      },
      {
        key: 'quotations',
        segment: 'sales/quotations',
        icon: FileText,
        permission: 'quotation.manage',
        keywords: ['estimate', 'proforma', 'sales order'],
      },
      {
        key: 'pos',
        segment: 'pos',
        icon: ScanBarcode,
        permission: 'pos.use',
        feature: 'pos',
        keywords: ['point of sale', 'counter', 'checkout'],
      },
      {
        key: 'orders',
        segment: 'orders',
        icon: Truck,
        permission: 'order.view',
        keywords: ['delivery', 'storefront orders'],
      },
      {
        key: 'customers',
        segment: 'customers',
        icon: Users,
        permission: 'customer.view',
        keywords: ['crm', 'clients', 'segments'],
      },
    ],
  },
  {
    key: 'catalog',
    items: [
      {
        key: 'products',
        segment: 'products',
        icon: Package,
        permission: 'product.view',
        keywords: ['items', 'services', 'variants'],
      },
      {
        key: 'categories',
        segment: 'categories',
        icon: FolderTree,
        permission: 'product.manage',
      },
      {
        key: 'collections',
        segment: 'collections',
        icon: LayoutGrid,
        permission: 'product.manage',
        feature: 'marketplace.showcase',
      },
      {
        key: 'inventory',
        segment: 'inventory',
        icon: Warehouse,
        permission: 'inventory.view',
        keywords: ['stock', 'transfers', 'batches'],
      },
      {
        key: 'purchasing',
        segment: 'purchasing',
        icon: ShoppingCart,
        permission: 'purchase.manage',
        keywords: ['vendors', 'purchase orders', 'bills'],
      },
      {
        key: 'expenses',
        segment: 'purchasing/expenses',
        icon: Wallet,
        permission: 'expense.manage',
      },
    ],
  },
  {
    key: 'finance',
    items: [
      {
        key: 'accounting',
        segment: 'accounting',
        icon: Landmark,
        permission: 'ledger.view',
        feature: 'accounting.basic',
        keywords: ['ledger', 'journal', 'chart of accounts'],
      },
      {
        key: 'banking',
        segment: 'accounting/banking',
        icon: Banknote,
        permission: 'bank.reconcile',
        feature: 'accounting.full',
        keywords: ['bank', 'reconcile', 'statement'],
      },
      {
        key: 'gst',
        segment: 'gst',
        icon: Percent,
        permission: 'ledger.view',
        feature: 'accounting.full',
        keywords: ['gstr-1', 'gstr-3b', 'tax returns'],
      },
    ],
  },
  {
    key: 'growth',
    items: [
      {
        key: 'campaigns',
        segment: 'campaigns',
        icon: Sparkles,
        permission: 'campaign.view',
        keywords: ['offers', 'coupons', 'rewards'],
      },
      {
        key: 'vouchers',
        segment: 'vouchers',
        icon: Ticket,
        permission: 'campaign.view',
        feature: 'vouchers',
      },
      { key: 'claims', segment: 'claims', icon: ClipboardCheck, permission: 'claim.review' },
      {
        key: 'draws',
        segment: 'draws',
        icon: Trophy,
        permission: 'draw.manage',
        feature: 'lucky_draws',
        keywords: ['lucky draw', 'winners'],
      },
      { key: 'gifts', segment: 'gifts', icon: Gift, permission: 'gift.manage', feature: 'gifts' },
      {
        key: 'loyalty',
        segment: 'loyalty',
        icon: Award,
        permission: 'loyalty.manage',
        feature: 'loyalty',
        keywords: ['points', 'tiers'],
      },
      {
        key: 'referrals',
        segment: 'referrals',
        icon: Share2,
        permission: 'loyalty.manage',
        feature: 'referrals',
      },
      { key: 'reviews', segment: 'reviews', icon: Star, permission: 'review.reply' },
    ],
  },
  {
    key: 'marketplace',
    items: [
      {
        key: 'storefront',
        segment: 'storefront',
        icon: Store,
        permission: 'storefront.manage',
        keywords: ['showcase', 'public page'],
      },
      {
        key: 'announcements',
        segment: 'announcements',
        icon: Megaphone,
        permission: 'announcement.publish',
      },
    ],
  },
  {
    key: 'company',
    items: [
      {
        key: 'company',
        segment: 'company',
        icon: Building,
        permission: 'organization.manage',
        keywords: ['profile', 'branches', 'verification'],
      },
      {
        key: 'team',
        segment: 'team',
        icon: UsersRound,
        permission: 'team.view',
        keywords: ['staff', 'roles', 'permissions'],
      },
      {
        key: 'billing',
        segment: 'billing',
        icon: CreditCard,
        permission: 'billing.manage',
        keywords: ['plan', 'subscription', 'upgrade'],
      },
      {
        key: 'settings',
        segment: 'settings',
        icon: Settings,
        permission: 'organization.manage',
        keywords: ['invoice series', 'fiscal year', 'templates'],
      },
      {
        key: 'audit',
        segment: 'audit',
        icon: ScrollText,
        permission: 'audit.view',
        keywords: ['log', 'history'],
      },
    ],
  },
];

/** "Create anything" entries of the command palette (`nav.dashboard.create.<key>`). */
export const DASHBOARD_CREATE_ACTIONS: readonly NavItem<DashboardCreateKey>[] = [
  {
    key: 'invoice',
    segment: 'sales/invoices/new',
    icon: ReceiptText,
    permission: 'invoice.create',
    keywords: ['bill', 'sale'],
  },
  {
    key: 'quotation',
    segment: 'sales/quotations/new',
    icon: FilePlus,
    permission: 'quotation.manage',
    keywords: ['estimate'],
  },
  {
    key: 'product',
    segment: 'products/new',
    icon: PackagePlus,
    permission: 'product.manage',
    keywords: ['item'],
  },
  {
    key: 'customer',
    segment: 'customers/new',
    icon: UserPlus,
    permission: 'customer.manage',
  },
  {
    key: 'campaign',
    segment: 'campaigns/new',
    icon: Sparkles,
    permission: 'campaign.manage',
    keywords: ['offer', 'coupon'],
  },
  {
    key: 'expense',
    segment: 'purchasing/expenses/new',
    icon: Wallet,
    permission: 'expense.manage',
  },
  {
    key: 'journal',
    segment: 'accounting/journals/new',
    icon: BookPlus,
    permission: 'ledger.post',
    feature: 'accounting.full',
    keywords: ['journal entry', 'voucher', 'ledger'],
  },
  {
    key: 'bankStatement',
    segment: 'accounting/banking/import',
    icon: FileUp,
    permission: 'bank.reconcile',
    feature: 'accounting.full',
    keywords: ['bank', 'statement', 'reconcile', 'import'],
  },
  {
    key: 'teamInvite',
    segment: 'team/invite',
    icon: UsersRound,
    permission: 'team.manage',
    keywords: ['staff', 'member'],
  },
];

/** Every sidebar item, flattened (active-item matching, feature checks). */
export const DASHBOARD_ITEMS: readonly NavItem<DashboardItemKey>[] = DASHBOARD_NAV.flatMap(
  (group) => group.items,
);

/** `/app/<orgSlug>`: the root every dashboard segment hangs from. */
export function dashboardBase(orgSlug: string): string {
  return `/app/${encodeURIComponent(orgSlug)}`;
}

/** Where each kind of record that dashboard search finds opens (`<segment>/<id>`). */
export const DASHBOARD_RECORD_SEGMENTS = {
  invoice: 'sales/invoices',
  customer: 'customers',
  product: 'products',
  campaign: 'campaigns',
} as const satisfies Record<SearchKind, string>;

export type DashboardRecordKind = keyof typeof DASHBOARD_RECORD_SEGMENTS;

export function isDashboardRecordKind(kind: string): kind is DashboardRecordKind {
  return Object.hasOwn(DASHBOARD_RECORD_SEGMENTS, kind);
}

/** `/app/acme/sales/invoices/<id>` for an invoice found by search. */
export function dashboardRecordHref(
  orgSlug: string,
  kind: DashboardRecordKind,
  id: string,
): string {
  return `${dashboardBase(orgSlug)}/${DASHBOARD_RECORD_SEGMENTS[kind]}/${encodeURIComponent(id)}`;
}

/**
 * True when a path below `/app/<orgSlug>` belongs to a registered destination (or a page beneath
 * one, like `products/42`). The "coming in this build" catch-all uses it to 404 everything else.
 */
export function isKnownDashboardPath(segments: readonly string[]): boolean {
  return isKnownSegmentPath([...DASHBOARD_ITEMS, ...DASHBOARD_CREATE_ACTIONS], segments);
}
