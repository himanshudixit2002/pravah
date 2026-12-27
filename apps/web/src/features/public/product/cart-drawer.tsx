'use client';

import { MoneyText } from '@/components/money-text';
import { cn } from '@/lib/cn';
import { signInPathFor } from '@/lib/routing/redirect';
import { Button } from '@pravah/ui-web/components/button';
import { Label } from '@pravah/ui-web/components/label';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@pravah/ui-web/components/sheet';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { CheckCircle2, Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { cartItemCount, cartSubtotal } from '../model/cart';
import { PUBLIC_NOT_CONNECTED } from '../model/loaded';
import { type OrderingMode } from '../model/types';
import { placeOrder } from '../server/actions';
import { useCart } from './cart-store';

type Fulfilment = 'pickup' | 'delivery';

export interface CartDrawerProps {
  readonly businessSlug: string;
  readonly businessName: string;
  readonly orderingMode: Exclude<OrderingMode, 'enquiry'>;
  readonly fulfilment: { readonly pickup: boolean; readonly delivery: boolean };
  readonly signedIn: boolean;
  /** Where sign-in brings the visitor back to. */
  readonly returnPath: string;
}

/**
 * The storefront cart in a side sheet: quantities, a display subtotal, pickup or delivery, a note,
 * then the orders module's `PlaceOrder` (it re-prices every line; online payment uses the mock
 * gateway outside production). Signed-out visitors are sent to sign-in and back.
 */
export function CartDrawer({ businessSlug, businessName, orderingMode, fulfilment, signedIn, returnPath }: CartDrawerProps) {
  const t = useTranslations('public.cart');
  const router = useRouter();
  const ids = useId();
  const [cart, dispatch] = useCart(businessSlug);
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<Fulfilment>(fulfilment.pickup ? 'pickup' : 'delivery');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [placed, setPlaced] = useState(false);
  const [pending, startTransition] = useTransition();
  const count = cartItemCount(cart);
  const methods = (['pickup', 'delivery'] as const).filter((option) => (option === 'pickup' ? fulfilment.pickup : fulfilment.delivery));

  const checkout = () => {
    setMessage(null);
    startTransition(async () => {
      const result = await placeOrder({
        businessSlug,
        lines: cart.lines.map((line) => ({ productId: line.productId, variantId: line.variantId, quantity: line.quantity })),
        fulfilment: method,
        note: note.trim() || null,
        payOnline: orderingMode === 'pay_online',
      });
      if (result.ok) {
        dispatch({ type: 'clear' });
        setNote('');
        setPlaced(true);
        return;
      }
      if (result.error.code === 'UNAUTHENTICATED') {
        router.push(signInPathFor(returnPath) as Route);
        return;
      }
      setMessage(result.error.code === PUBLIC_NOT_CONNECTED ? t('notConnected') : result.error.message || t('failed'));
    });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setPlaced(false);
      }}
    >
      <SheetTrigger asChild>
        <Button type="button" variant="outline" leadingIcon={<ShoppingCart />} aria-label={`${t('open')}: ${t('count', { count })}`}>
          {t('count', { count })}
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="flex w-full flex-col sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t('title')}</SheetTitle>
          <SheetDescription>{businessName}</SheetDescription>
        </SheetHeader>
        {placed ? (
          <div role="status" className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
            <CheckCircle2 aria-hidden="true" className="size-12 text-success" />
            <p className="font-medium text-foreground">{t('placed')}</p>
            <Button asChild variant="outline">
              <Link href={'/account/purchases' as Route}>{t('viewOrders')}</Link>
            </Button>
          </div>
        ) : cart.lines.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <ShoppingCart aria-hidden="true" className="size-10 text-muted-foreground" />
            <p className="font-medium text-foreground">{t('empty')}</p>
            <p className="text-sm text-muted-foreground">{t('emptyDescription')}</p>
          </div>
        ) : (
          <div className="flex-1 space-y-6 overflow-y-auto py-4">
            <ul className="divide-y divide-border">
              {cart.lines.map((line) => (
                <li key={`${line.productId}:${line.variantId ?? ''}`} className="flex items-start gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-foreground">{line.name}</p>
                    {line.variantLabel ? <p className="text-xs text-muted-foreground">{line.variantLabel}</p> : null}
                    <MoneyText value={line.unitPrice} trimZeroFraction className="text-sm text-muted-foreground" />
                  </div>
                  <div className="flex items-center gap-1" role="group" aria-label={t('quantity', { name: line.name })}>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      aria-label={t('decrease', { name: line.name })}
                      onClick={() => dispatch({ type: 'setQuantity', productId: line.productId, variantId: line.variantId, quantity: line.quantity - 1 })}
                    >
                      <Minus aria-hidden="true" />
                    </Button>
                    <span className="w-8 text-center text-sm font-semibold tabular-nums" aria-live="polite">
                      {line.quantity}
                    </span>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      aria-label={t('increase', { name: line.name })}
                      onClick={() => dispatch({ type: 'setQuantity', productId: line.productId, variantId: line.variantId, quantity: line.quantity + 1 })}
                    >
                      <Plus aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t('remove', { name: line.name })}
                      onClick={() => dispatch({ type: 'remove', productId: line.productId, variantId: line.variantId })}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            {methods.length > 1 ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">{t('fulfilment')}</legend>
                <div className="grid grid-cols-2 gap-2">
                  {methods.map((option) => (
                    <label
                      key={option}
                      className={cn(
                        'flex cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring pointer-coarse:min-h-11',
                        method === option ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground',
                      )}
                    >
                      <input
                        type="radio"
                        name={`${ids}-fulfilment`}
                        value={option}
                        checked={method === option}
                        onChange={() => setMethod(option)}
                        className="sr-only"
                      />
                      {t(option)}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor={`${ids}-note`}>{t('note')}</Label>
              <Textarea id={`${ids}-note`} value={note} rows={2} maxLength={500} placeholder={t('notePlaceholder')} onChange={(event) => setNote(event.target.value)} />
            </div>
          </div>
        )}
        {!placed && cart.lines.length > 0 ? (
          <SheetFooter className="flex-col gap-3 border-t border-border pt-4 sm:flex-col">
            <div className="flex items-center justify-between text-base font-semibold">
              <span>{t('subtotal')}</span>
              <MoneyText value={cartSubtotal(cart)} />
            </div>
            <p className="text-xs text-muted-foreground">{t('estimateNote')}</p>
            {orderingMode === 'pay_online' ? <p className="text-xs text-muted-foreground">{t('mockPayment')}</p> : null}
            {message ? (
              <p role="alert" className="text-sm font-medium text-destructive">
                {message}
              </p>
            ) : null}
            {signedIn ? (
              <Button type="button" size="lg" fullWidth loading={pending} loadingLabel={t('placing')} onClick={checkout}>
                {orderingMode === 'pay_online' ? t('payOnline') : t('checkout')}
              </Button>
            ) : (
              <Button asChild size="lg" fullWidth>
                <Link href={signInPathFor(returnPath) as Route}>{t('signIn')}</Link>
              </Button>
            )}
          </SheetFooter>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
