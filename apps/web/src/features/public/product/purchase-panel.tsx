'use client';

import { cn } from '@/lib/cn';
import { Button } from '@pravah/ui-web/components/button';
import { MessageCircle, Phone, ShoppingCart } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { PriceTag } from '../components/product-card';
import { notify } from '../components/notify';
import { telHref, whatsappHref } from '../model/contact-links';
import { type OrderingMode, type ProductDetailView } from '../model/types';
import { findVariant, initialSelection, isAvailable, optionGroups, variantLabel, type Selection } from '../model/variants';
import { dispatchCart } from './cart-store';

export interface PurchasePanelProps {
  readonly product: ProductDetailView;
  readonly business: { readonly slug: string; readonly name: string; readonly phone: string | null; readonly whatsapp: string | null };
  readonly orderingMode: OrderingMode;
}

/**
 * Price, variant choice and the next step the business offers (SPEC "Storefront ordering is
 * configurable"): enquiry-only stores get WhatsApp and call buttons with the product named in the
 * message; stores that take orders get "Add to cart".
 */
export function PurchasePanel({ product, business, orderingMode }: PurchasePanelProps) {
  const t = useTranslations('public.product');
  const ids = useId();
  const [selection, setSelection] = useState<Selection>(() => initialSelection(product.variants));
  const groups = optionGroups(product.variants);
  const variant = product.variants.length > 0 ? findVariant(product.variants, selection) : null;
  const unavailable = product.variants.length > 0 && variant === null;
  const price = variant?.price ?? product.price;
  const mrp = variant ? variant.mrp : product.mrp;
  const label = variantLabel(variant);
  const productName = label ? `${product.name} (${label})` : product.name;

  const addToCart = () => {
    if (unavailable) return;
    dispatchCart(business.slug, {
      type: 'add',
      line: { productId: product.id, variantId: variant?.id ?? null, name: product.name, variantLabel: label, unitPrice: price, quantity: 1 },
    });
    void notify.success(t('added'));
  };

  const whatsapp = whatsappHref(business.whatsapp ?? business.phone, t('enquiryMessage', { business: business.name, product: productName }));
  const call = telHref(business.phone);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <PriceTag price={price} mrp={mrp} size="lg" />
        <p className="text-xs text-muted-foreground">
          {t('inclusiveTaxes')}
          {product.unit ? ` · ${t('unit', { unit: product.unit })}` : ''}
        </p>
      </div>
      {groups.length > 0 ? (
        <div className="space-y-4">
          {groups.map((group) => (
            <fieldset key={group.name} className="space-y-2">
              <legend className="text-sm font-medium text-foreground">{group.name}</legend>
              <div role="radiogroup" aria-label={group.name} className="flex flex-wrap gap-2">
                {group.values.map((value) => {
                  const checked = selection[group.name] === value;
                  const available = isAvailable(product.variants, selection, group.name, value);
                  return (
                    <label
                      key={value}
                      className={cn(
                        'cursor-pointer rounded-lg border px-3.5 py-2 text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring pointer-coarse:min-h-11',
                        checked ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-foreground hover:bg-muted',
                        !available && !checked && 'text-muted-foreground line-through',
                      )}
                    >
                      <input
                        type="radio"
                        name={`${ids}-${group.name}`}
                        value={value}
                        checked={checked}
                        onChange={() => setSelection((current) => ({ ...current, [group.name]: value }))}
                        className="sr-only"
                      />
                      {value}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
          {unavailable ? (
            <p role="status" className="text-sm text-destructive">
              {t('unavailableCombination')}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {orderingMode === 'enquiry' ? (
          <>
            {whatsapp ? (
              <Button asChild size="lg" leadingIcon={<MessageCircle />}>
                <a href={whatsapp} target="_blank" rel="noopener noreferrer">
                  {t('enquire')}
                </a>
              </Button>
            ) : null}
            {call ? (
              <Button asChild size="lg" variant="outline" leadingIcon={<Phone />}>
                <a href={call}>{t('call')}</a>
              </Button>
            ) : null}
          </>
        ) : (
          <Button type="button" size="lg" leadingIcon={<ShoppingCart />} disabled={unavailable} onClick={addToCart}>
            {t('addToCart')}
          </Button>
        )}
      </div>
    </div>
  );
}
