import { asId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type DocumentShareSender } from '../../domain/ports';

/** Any `DocumentShareSender`: accepts a well-formed message and returns a message id. */
export function documentShareSenderContract(factory: () => DocumentShareSender | Promise<DocumentShareSender>): void {
  it('sends a document link and returns a message id', async () => {
    const sender = await factory();
    const sent = await sender.send({
      organizationId: asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
      channel: 'email',
      to: 'buyer@example.com',
      subject: 'Invoice INV/2026-27/0001',
      body: 'Invoice INV/2026-27/0001 for ₹590.00',
      link: 'https://pravah.test/q/token',
      documentType: 'invoice',
      documentId: 'bbbbbbbb-0000-4000-8000-000000000001',
    });
    expect(sent.ok && sent.value.messageId.length).toBeGreaterThan(0);
  });
}
