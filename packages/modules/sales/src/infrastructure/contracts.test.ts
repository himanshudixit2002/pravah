import { describeContract } from '@pravah/testing';
import { Money } from '@pravah/kernel';
import { createInMemorySales, IN_MEMORY_QR_SECRET } from './factories';
import { WebCryptoQrSigner } from './adapters/qr-signer';
import { MockDocumentShareSender, MockRewardsRedemption } from './mocks';
import {
  CONTRACT_CART,
  documentShareSenderContract,
  invoiceRepositoryContract,
  qrSignerContract,
  rewardsRedemptionContract,
} from './__contracts__';

describeContract('InvoiceRepository + PaymentRecordRepository', () => createInMemorySales().deps, invoiceRepositoryContract, 'in-memory');
describeContract('QrSigner', () => new WebCryptoQrSigner(IN_MEMORY_QR_SECRET), qrSignerContract, 'web crypto');
describeContract('DocumentShareSender', () => new MockDocumentShareSender(), documentShareSenderContract, 'mock');
describeContract(
  'RewardsRedemptionPort',
  () => {
    const port = new MockRewardsRedemption();
    port.register('WELCOME10', { kind: 'coupon', campaignId: null, treatment: 'discount_allowed', percentBasisPoints: 1000, cap: Money.of(5_000, 'INR') });
    return { port, validCode: 'WELCOME10', cart: CONTRACT_CART };
  },
  rewardsRedemptionContract,
  'mock',
);
