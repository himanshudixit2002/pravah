import { type CatalogModule } from '@pravah/catalog';
import { type CustomersModule } from '@pravah/customers';
import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { OrganizationErrors, type OrganizationsModule } from '@pravah/organizations';
import { type BusinessType } from './lib/taxonomy';

/**
 * "Load sample data": example products and customers so an owner can explore the dashboard before
 * entering real data. Everything goes through the modules' use cases (plan limits, permissions and
 * RLS apply as for real data) and is tagged `sample`, so it is easy to find and delete. The
 * organizations module's `MarkSampleDataLoaded` makes the action a one-time thing.
 *
 * The seed item's `seedSampleOrganization` (in `packages/demo-data`) also seeds invoices and a
 * campaign through the sales and rewards modules; the web app reaches those once item 16 wires them
 * (see SHELL_REQUESTS item 19.6). Until then this seeder covers the modules the container serves.
 */

export interface SampleDataSummary {
  readonly products: number;
  readonly customers: number;
}

/** Port: what fills an organization with sample records. */
export interface SampleDataSeeder {
  seed(input: {
    readonly organizationId: string;
    readonly businessType: BusinessType;
    readonly ctx: ActorContext;
  }): AsyncResult<SampleDataSummary>;
}

interface SampleProduct {
  readonly name: string;
  readonly type: 'product' | 'service';
  /** Paise. */
  readonly priceMinor: number;
  readonly taxRateBasisPoints: number;
  readonly hsnSac: string;
}

const RS = 100;

/** Sample catalogs per business type: everyday items with realistic GST rates, HSN codes for goods
 * and six-digit SAC codes (starting with 99) for services, as the catalog requires. */
export const SAMPLE_PRODUCTS: Readonly<Record<BusinessType, readonly SampleProduct[]>> = {
  retail: [
    {
      name: 'Basmati rice 5 kg',
      type: 'product',
      priceMinor: 649 * RS,
      taxRateBasisPoints: 500,
      hsnSac: '1006',
    },
    {
      name: 'Toor dal 1 kg',
      type: 'product',
      priceMinor: 179 * RS,
      taxRateBasisPoints: 0,
      hsnSac: '0713',
    },
    {
      name: 'Cold-pressed groundnut oil 1 l',
      type: 'product',
      priceMinor: 289 * RS,
      taxRateBasisPoints: 500,
      hsnSac: '1508',
    },
    {
      name: 'Cotton kurta',
      type: 'product',
      priceMinor: 899 * RS,
      taxRateBasisPoints: 500,
      hsnSac: '6206',
    },
    {
      name: 'Bluetooth earphones',
      type: 'product',
      priceMinor: 1499 * RS,
      taxRateBasisPoints: 1800,
      hsnSac: '8518',
    },
    {
      name: 'Home delivery',
      type: 'service',
      priceMinor: 40 * RS,
      taxRateBasisPoints: 1800,
      hsnSac: '996812',
    },
  ],
  food_beverage: [
    {
      name: 'Masala chai',
      type: 'product',
      priceMinor: 30 * RS,
      taxRateBasisPoints: 500,
      hsnSac: '2101',
    },
    {
      name: 'Filter coffee',
      type: 'product',
      priceMinor: 45 * RS,
      taxRateBasisPoints: 500,
      hsnSac: '2101',
    },
    {
      name: 'Veg sandwich',
      type: 'product',
      priceMinor: 90 * RS,
      taxRateBasisPoints: 500,
      hsnSac: '1905',
    },
    {
      name: 'Chocolate truffle cake 500 g',
      type: 'product',
      priceMinor: 550 * RS,
      taxRateBasisPoints: 1800,
      hsnSac: '1905',
    },
    {
      name: 'Kaju katli 250 g',
      type: 'product',
      priceMinor: 320 * RS,
      taxRateBasisPoints: 500,
      hsnSac: '1704',
    },
    {
      name: 'Party catering per plate',
      type: 'service',
      priceMinor: 350 * RS,
      taxRateBasisPoints: 500,
      hsnSac: '996334',
    },
  ],
  services: [
    {
      name: 'Haircut',
      type: 'service',
      priceMinor: 300 * RS,
      taxRateBasisPoints: 1800,
      hsnSac: '999721',
    },
    {
      name: 'Facial',
      type: 'service',
      priceMinor: 1200 * RS,
      taxRateBasisPoints: 1800,
      hsnSac: '999722',
    },
    {
      name: 'Phone screen repair',
      type: 'service',
      priceMinor: 1800 * RS,
      taxRateBasisPoints: 1800,
      hsnSac: '998713',
    },
    {
      name: 'Monthly gym membership',
      type: 'service',
      priceMinor: 1500 * RS,
      taxRateBasisPoints: 1800,
      hsnSac: '999723',
    },
    {
      name: 'Maths tuition, 1 month',
      type: 'service',
      priceMinor: 2500 * RS,
      taxRateBasisPoints: 1800,
      hsnSac: '999293',
    },
    {
      name: 'Hair serum 100 ml',
      type: 'product',
      priceMinor: 450 * RS,
      taxRateBasisPoints: 1800,
      hsnSac: '3305',
    },
  ],
};

/** Sample customers: no phone numbers (nothing must ever be texted), documentation e-mails only. */
export const SAMPLE_CUSTOMERS: readonly { readonly displayName: string; readonly email: string }[] =
  [
    { displayName: 'Ananya Iyer', email: 'ananya.iyer@example.com' },
    { displayName: 'Rohit Sharma', email: 'rohit.sharma@example.com' },
    { displayName: 'Fatima Khan', email: 'fatima.khan@example.com' },
    { displayName: 'Gurpreet Singh', email: 'gurpreet.singh@example.com' },
    { displayName: 'Meera Nair', email: 'meera.nair@example.com' },
  ];

export const SAMPLE_TAG = 'sample';

/** Seeds through the catalog and customers use cases; retries are no-ops (idempotency keys). */
export function createModuleSampleDataSeeder(modules: {
  readonly catalog: Pick<CatalogModule, 'createProduct'>;
  readonly customers: Pick<CustomersModule, 'useCases'>;
}): SampleDataSeeder {
  return {
    async seed({ organizationId, businessType, ctx }) {
      let products = 0;
      for (const [index, product] of SAMPLE_PRODUCTS[businessType].entries()) {
        const created = await modules.catalog.createProduct.execute(
          {
            type: product.type,
            name: product.name,
            tags: [SAMPLE_TAG],
            unit: product.type === 'service' ? 'unit' : 'pcs',
            tax: { hsnSac: product.hsnSac, taxRateBasisPoints: product.taxRateBasisPoints },
            variants: [
              {
                isDefault: true,
                pricing: { selling: { amount: String(product.priceMinor), currency: 'INR' } },
              },
            ],
            idempotencyKey: `sample-data:${organizationId}:product:${index}`,
          },
          ctx,
        );
        if (!created.ok) return created;
        products += 1;
      }
      let customers = 0;
      for (const customer of SAMPLE_CUSTOMERS) {
        const created = await modules.customers.useCases.createCustomer.execute(
          { ...customer, tags: [SAMPLE_TAG], onDuplicate: 'return_existing' },
          ctx,
        );
        if (!created.ok) return created;
        customers += 1;
      }
      return ok({ products, customers });
    },
  };
}

/**
 * The `LoadSampleData` action's flow: refuse a second load, seed, then record that sample data is
 * loaded (the dashboard shows a "sample data" notice with a way to clear it).
 */
export async function loadSampleData(input: {
  readonly organizations: OrganizationsModule;
  readonly seeder: SampleDataSeeder;
  readonly ctx: ActorContext;
  readonly organizationId: string;
  readonly businessType: BusinessType;
}): AsyncResult<SampleDataSummary> {
  const settings = await input.organizations.queries.getSettings.execute(input.ctx);
  if (!settings.ok) return settings;
  if (settings.value.sampleDataLoadedAt !== null) {
    return err(OrganizationErrors.SampleDataAlreadyLoaded());
  }
  const seeded = await input.seeder.seed({
    organizationId: input.organizationId,
    businessType: input.businessType,
    ctx: input.ctx,
  });
  if (!seeded.ok) return seeded;
  const marked = await input.organizations.useCases.markSampleDataLoaded.execute({}, input.ctx);
  if (!marked.ok) return marked;
  return ok(seeded.value);
}
