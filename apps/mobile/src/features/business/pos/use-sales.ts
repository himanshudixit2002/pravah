import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { unwrapAsync } from '@/lib/errors';
import { type Cart } from '../cart/cart';
import { type CartTotals } from '../cart/pricing';
import { type TenderPlan } from '../cart/tenders';
import { type InvoiceDto, type MethodAmountDto } from '../data/gateways/sales';
import { requireService } from '../data/not-connected';
import { businessKeys } from '../data/query-keys';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { issueInvoiceInput, posCheckoutInput } from './checkout-input';

/**
 * After a sale: the new invoice goes straight into the cache (the receipt opens without a second
 * fetch) and everything a sale changes (stock, today's figures, the cash drawer) refreshes.
 */
function useAfterSale() {
  const { userId, organizationId } = useBusinessSession();
  const queryClient = useQueryClient();
  return (invoice: InvoiceDto) => {
    queryClient.setQueryData(
      businessKeys.sales.invoice(userId, organizationId, invoice.id),
      invoice,
    );
    for (const key of [
      businessKeys.sales.all(userId, organizationId),
      businessKeys.inventory.all(userId, organizationId),
      ['reporting', userId, organizationId],
    ]) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };
}

/** A counter sale through sales' `PosCheckout`: issue, payments and codes in one transaction. */
export function usePosCheckout() {
  const { actorContext } = useBusinessSession();
  const { sales } = useBusinessServices();
  const afterSale = useAfterSale();
  return useMutation({
    mutationFn: (input: {
      readonly cart: Cart;
      readonly totals: CartTotals;
      readonly plan: TenderPlan;
      readonly branchId: string;
      readonly idempotencyKey: string;
    }) =>
      unwrapAsync(
        requireService(sales, 'sales').posCheckout(posCheckoutInput(input), actorContext()),
      ),
    onSuccess: afterSale,
  });
}

/** A quick invoice through sales' `IssueInvoice`, unpaid until the customer pays by link or UPI. */
export function useIssueInvoice() {
  const { actorContext } = useBusinessSession();
  const { sales } = useBusinessServices();
  const afterSale = useAfterSale();
  return useMutation({
    mutationFn: (input: {
      readonly cart: Cart;
      readonly branchId: string;
      readonly idempotencyKey: string;
    }) =>
      unwrapAsync(
        requireService(sales, 'sales').issueInvoice(
          issueInvoiceInput(input.cart, input.branchId, input.idempotencyKey),
          actorContext(),
        ),
      ),
    onSuccess: afterSale,
  });
}

export function useInvoice(invoiceId: string) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { sales } = useBusinessServices();
  return useQuery({
    queryKey: businessKeys.sales.invoice(userId, organizationId, invoiceId),
    queryFn: () =>
      unwrapAsync(requireService(sales, 'sales').getInvoice(invoiceId, actorContext())),
    enabled: sales !== null,
  });
}

/** The open cash session of the branch (expected amounts per method), or null. */
export function useCashSession(branchId: string | null) {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { sales } = useBusinessServices();
  return useQuery({
    queryKey: businessKeys.sales.cashSession(userId, organizationId, branchId ?? 'none'),
    queryFn: () =>
      unwrapAsync(requireService(sales, 'sales').getCashSession(branchId ?? '', actorContext())),
    enabled: sales !== null && branchId !== null,
  });
}

export function useOpenCashSession() {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { sales } = useBusinessServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      readonly branchId: string;
      readonly openingFloat: MethodAmountDto['amount'];
    }) => unwrapAsync(requireService(sales, 'sales').openCashSession(input, actorContext())),
    onSuccess: (session) => {
      queryClient.setQueryData(
        businessKeys.sales.cashSession(userId, organizationId, session.branchId),
        session,
      );
    },
  });
}

export function useCloseCashSession() {
  const { userId, organizationId, actorContext } = useBusinessSession();
  const { sales } = useBusinessServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      readonly sessionId: string;
      readonly counted: readonly MethodAmountDto[];
      readonly notes: string | null;
    }) => unwrapAsync(requireService(sales, 'sales').closeCashSession(input, actorContext())),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: businessKeys.sales.all(userId, organizationId),
      });
    },
  });
}
