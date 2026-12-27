import {
  type ActiveCampaignsDto,
  type LowStockDto,
  type TopCustomersDto,
  type TopProductsDto,
  type UpcomingDrawsDto,
} from '@pravah/reporting';
import { Badge } from '@pravah/ui-web';
import { getLocale, getTranslations } from 'next-intl/server';
import { MoneyText } from '@/components/money-text';
import { formatDateTime, formatNumber } from '@/i18n/format';
import { WidgetEmpty } from './widget-card';

/**
 * The home page's ranked and listed widgets. Read models carry ids; display names come from the
 * modules that own them (catalog snapshots, customers) and fall back to a short reference.
 */
function share(basisPoints: string | null, locale: string): string | null {
  if (basisPoints === null) return null;
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(
    Number(basisPoints) / 10_000,
  );
}

/** Quantities are scaled by 1000 (`quantity_scaled`); show up to three decimals. */
function quantity(scaled: string, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(Number(scaled) / 1000);
}

export async function TopProductsList({ data }: { readonly data: TopProductsDto }) {
  const [t, locale] = await Promise.all([getTranslations('dashboard.home.lists'), getLocale()]);
  if (data.items.length === 0) return <WidgetEmpty>{t('noSales')}</WidgetEmpty>;
  return (
    <ol className="grid gap-3">
      {data.items.map((item, index) => (
        <li key={`${item.productId}-${item.variantId ?? ''}`} className="flex items-center gap-3 text-sm">
          <span className="w-5 text-muted-foreground tabular-nums">{index + 1}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{item.label}</span>
            <span className="text-xs text-muted-foreground">
              {t('units', { quantity: quantity(item.quantity.scaled, locale), unit: item.quantity.unit })}
            </span>
          </span>
          <span className="text-right">
            <MoneyText value={item.revenue} trimZeroFraction />
            {share(item.shareBasisPoints, locale) ? (
              <span className="block text-xs text-muted-foreground">{share(item.shareBasisPoints, locale)}</span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

export async function TopCustomersList({
  data,
  names,
}: {
  readonly data: TopCustomersDto;
  readonly names: Readonly<Record<string, string>>;
}) {
  const [t, locale] = await Promise.all([getTranslations('dashboard.home.lists'), getLocale()]);
  if (data.items.length === 0) return <WidgetEmpty>{t('noCustomers')}</WidgetEmpty>;
  return (
    <ol className="grid gap-3">
      {data.items.map((item, index) => (
        <li key={item.customerId} className="flex items-center gap-3 text-sm">
          <span className="w-5 text-muted-foreground tabular-nums">{index + 1}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">
              {names[item.customerId] ?? t('customerReference', { reference: item.customerId.slice(0, 8) })}
            </span>
            <span className="text-xs text-muted-foreground">
              {t('invoices', { count: item.invoiceCount })}
            </span>
          </span>
          <span className="text-right">
            <MoneyText value={item.revenue} trimZeroFraction />
            {share(item.shareBasisPoints, locale) ? (
              <span className="block text-xs text-muted-foreground">{share(item.shareBasisPoints, locale)}</span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

export async function LowStockList({
  data,
  names,
}: {
  readonly data: LowStockDto;
  readonly names: Readonly<Record<string, string>>;
}) {
  const [t, locale] = await Promise.all([getTranslations('dashboard.home.lists'), getLocale()]);
  if (data.items.length === 0) return <WidgetEmpty>{t('stockHealthy')}</WidgetEmpty>;
  return (
    <ul className="grid gap-3">
      {data.items.map((item) => (
        <li key={`${item.locationId}-${item.productId}-${item.variantId ?? ''}`} className="flex items-center justify-between gap-3 text-sm">
          <span className="min-w-0">
            <span className="block truncate font-medium">
              {names[item.variantId ?? item.productId] ?? t('productReference', { reference: item.productId.slice(0, 8) })}
            </span>
            <span className="text-xs text-muted-foreground">
              {t('reorderAt', { level: quantity(item.reorderLevel.scaled, locale), unit: item.reorderLevel.unit })}
            </span>
          </span>
          <Badge variant={item.stockOut ? 'destructive' : 'warning'}>
            {item.stockOut
              ? t('stockOut')
              : t('onHand', { quantity: quantity(item.estimatedOnHand.scaled, locale), unit: item.estimatedOnHand.unit })}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

export async function CampaignsList({ data }: { readonly data: ActiveCampaignsDto }) {
  const [t, locale] = await Promise.all([getTranslations('dashboard.home.lists'), getLocale()]);
  if (data.items.length === 0) return <WidgetEmpty>{t('noCampaigns')}</WidgetEmpty>;
  return (
    <ul className="grid gap-3">
      {data.items.map((campaign) => (
        <li key={campaign.campaignId} className="grid gap-1 text-sm">
          <span className="truncate font-medium">{campaign.name ?? t('untitledCampaign')}</span>
          <span className="text-xs text-muted-foreground">
            {t('redemptions', {
              redeemed: formatNumber(campaign.redeemed, { locale }),
              issued: formatNumber(campaign.issued, { locale }),
            })}
            {share(campaign.redemptionRateBasisPoints, locale)
              ? ` · ${share(campaign.redemptionRateBasisPoints, locale)}`
              : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

export async function DrawsList({
  data,
  timeZone,
}: {
  readonly data: UpcomingDrawsDto;
  readonly timeZone: string;
}) {
  const [t, locale] = await Promise.all([getTranslations('dashboard.home.lists'), getLocale()]);
  if (data.items.length === 0) return <WidgetEmpty>{t('noDraws')}</WidgetEmpty>;
  return (
    <ul className="grid gap-3">
      {data.items.map((draw) => (
        <li key={draw.drawId} className="flex items-center justify-between gap-3 text-sm">
          <span className="font-medium">{formatDateTime(draw.scheduledAt, { locale, timeZone })}</span>
          <span className="text-xs text-muted-foreground">
            {t('entries', {
              entries: formatNumber(draw.entries, { locale }),
              participants: formatNumber(draw.participants, { locale }),
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}
