import { asId } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { FIXTURE_ORG, LOCATION_MAIN, LOCATION_WAREHOUSE } from '../domain/testing/fixtures';
import {
  settingsRepositoryContract,
  stockRepositoryContract,
  transferRepositoryContract,
} from './__contracts__';
import { createInventoryTestKit } from './test-kit';

function fixture() {
  const kit = createInventoryTestKit();
  return {
    kit,
    meta: { actorId: null, correlationId: 'contract', causationId: null, now: kit.clock.now() },
    newId: () => kit.ids.next(),
  };
}

describeContract(
  'StockRepository',
  () => {
    const { kit, meta, newId } = fixture();
    return {
      repository: kit.deps.stock,
      organizationId: FIXTURE_ORG,
      locationId: LOCATION_MAIN,
      variantId: kit.items.tea.variantId,
      newId,
      meta,
    };
  },
  stockRepositoryContract,
  'in-memory',
);

describeContract(
  'TransferRepository',
  () => {
    const { kit, meta, newId } = fixture();
    return {
      transfers: kit.deps.transfers,
      stock: kit.deps.stock,
      organizationId: FIXTURE_ORG,
      fromLocationId: LOCATION_MAIN,
      toLocationId: LOCATION_WAREHOUSE,
      variantId: kit.items.tea.variantId,
      newTransferId: () => asId<'StockTransferId'>(kit.ids.next()),
      newId,
      meta,
    };
  },
  transferRepositoryContract,
  'in-memory',
);

describeContract(
  'InventorySettingsRepository',
  () => ({ settings: createInventoryTestKit().deps.settings, organizationId: FIXTURE_ORG }),
  settingsRepositoryContract,
  'in-memory',
);
