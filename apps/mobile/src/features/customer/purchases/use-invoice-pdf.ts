import { CommonErrors } from '@pravah/kernel';
import { useMutation } from '@tanstack/react-query';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useTranslation } from 'react-i18next';
import { DomainFailure } from '@/lib/errors';
import { useAuth } from '@/providers/AuthProvider';
import { useContainer } from '@/providers/ContainerProvider';
import { CustomerErrors } from '../data/errors';
import { type InvoiceSummary } from '../data/purchases';

/** The web app renders invoice PDFs (`app/api/invoices/[id]/pdf`, pdf-lib); the app fetches them. */
export function invoicePdfUrl(appUrl: string, invoiceId: string): string {
  return `${appUrl.replace(/\/+$/, '')}/api/invoices/${encodeURIComponent(invoiceId)}/pdf`;
}

/** A file name that is safe on every platform: "invoice-INV-2026-27-0042.pdf". */
export function invoiceFileName(number: string): string {
  const safe = number.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `invoice-${safe === '' ? 'document' : safe}.pdf`;
}

/**
 * Downloads an invoice PDF through the web route with the signed-in user's access token (the route
 * checks the invoice belongs to a customer linked to this user), then opens the share sheet so it
 * can be saved, printed or sent on WhatsApp.
 */
export function useShareInvoicePdf() {
  const { t } = useTranslation();
  const container = useContainer();
  const { session } = useAuth();
  return useMutation({
    mutationFn: async (invoice: Pick<InvoiceSummary, 'id' | 'number'>) => {
      if (session === null) throw new DomainFailure(CommonErrors.Unauthenticated());
      const target = new File(Paths.cache, invoiceFileName(invoice.number));
      let uri: string;
      try {
        const file = await File.downloadFileAsync(
          invoicePdfUrl(container.env.EXPO_PUBLIC_APP_URL, invoice.id),
          target,
          {
            headers: {
              Authorization: `Bearer ${session.accessToken}`,
              Accept: 'application/pdf',
            },
            idempotent: true,
          },
        );
        uri = file.uri;
      } catch (error) {
        container.logger.warn('invoice pdf download failed', { invoiceId: invoice.id });
        throw new DomainFailure(CustomerErrors.DownloadFailed({ invoiceId: invoice.id }, String(error)));
      }
      if (!(await Sharing.isAvailableAsync())) return uri;
      await Sharing.shareAsync(uri, {
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf',
        dialogTitle: t('customer.invoices.shareTitle', { number: invoice.number }),
      });
      return uri;
    },
  });
}
