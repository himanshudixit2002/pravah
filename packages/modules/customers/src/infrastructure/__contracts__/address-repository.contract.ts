import { unwrapOrThrow } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { createAddress, type AddressProps } from '../../domain/address';
import { ORG_A, ORG_B, USER_1, insertCustomer, type CustomersAdapterBundle } from './bundle';

/** Addresses belong to one customer; at most one of them is the default. */
export const addressRepositoryContract: ContractSuite<CustomersAdapterBundle> = (factory) => {
  it('stores addresses and keeps a single default per customer', async () => {
    const b = await factory();
    const ravi = await insertCustomer(b, ORG_A, 'Ravi', { phone: '9876543210' });
    const meera = await insertCustomer(b, ORG_A, 'Meera', { phone: '9876543211' });
    const make = (customerId: AddressProps['customerId'], line1: string, isDefault: boolean) => {
      b.clock.advance(1000);
      return unwrapOrThrow(
        createAddress({
          id: b.ids.next(),
          customerId,
          organizationId: ORG_A,
          actorId: USER_1,
          now: b.clock.now(),
          line1,
          city: 'Pune',
          stateCode: '27',
          pincode: '411001',
          isDefault,
        }),
      );
    };
    const home = unwrapOrThrow(await b.addresses.insert(make(ravi.id, 'Home', true)));
    expect(home).toMatchObject({ line1: 'Home', isDefault: true, country: 'IN', stateCode: '27' });
    unwrapOrThrow(await b.addresses.insert(make(ravi.id, 'Office', false)));
    unwrapOrThrow(await b.addresses.insert(make(ravi.id, 'Farm', true)));
    unwrapOrThrow(await b.addresses.insert(make(meera.id, 'Meera home', true)));
    const list = unwrapOrThrow(await b.addresses.listForCustomer(ORG_A, ravi.id));
    expect(list.map((a) => [a.line1, a.isDefault])).toEqual([
      ['Home', false],
      ['Office', false],
      ['Farm', true],
    ]);
    expect(
      unwrapOrThrow(await b.addresses.listForCustomer(ORG_A, meera.id)).map((a) => a.isDefault),
    ).toEqual([true]);
    expect(unwrapOrThrow(await b.addresses.listForCustomer(ORG_B, ravi.id))).toEqual([]);
  });

  it('never attaches an address to a customer of another organization', async () => {
    const b = await factory();
    const inB = await insertCustomer(b, ORG_B, 'Ravi B', { phone: '9876543210' });
    const smuggled = unwrapOrThrow(
      createAddress({
        id: b.ids.next(),
        customerId: inB.id,
        organizationId: ORG_A,
        actorId: USER_1,
        now: b.clock.now(),
        line1: '1 MG Road',
        city: 'Pune',
        isDefault: true,
      }),
    );
    const refused = await b.addresses.insert(smuggled);
    expect(!refused.ok && refused.error.code).toBe('CUSTOMER_NOT_FOUND');
    expect(unwrapOrThrow(await b.addresses.listForCustomer(ORG_A, inB.id))).toEqual([]);
    expect(unwrapOrThrow(await b.addresses.listForCustomer(ORG_B, inB.id))).toEqual([]);
  });
};
