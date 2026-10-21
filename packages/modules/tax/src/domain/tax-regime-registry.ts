import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { TaxErrors } from './errors';
import { type TaxCalculator } from './ports';

export type TaxCalculatorFactory = () => TaxCalculator;

/**
 * Open/closed extension point: a new country's tax regime is one `register` call in the composition
 * root; nothing that consumes `TaxCalculator` changes. Country codes are ISO 3166-1 alpha-2, upper case.
 */
export class TaxRegimeRegistry {
  private readonly factories = new Map<string, TaxCalculatorFactory>();
  private readonly instances = new Map<string, TaxCalculator>();

  register(countryCode: string, factory: TaxCalculatorFactory): Result<void, DomainError> {
    const code = normalizeCountryCode(countryCode);
    if (this.factories.has(code))
      return err(TaxErrors.RegimeAlreadyRegistered({ countryCode: code }));
    this.factories.set(code, factory);
    return ok();
  }

  /** Replaces an existing registration (tests, feature flags). */
  override(countryCode: string, factory: TaxCalculatorFactory): void {
    const code = normalizeCountryCode(countryCode);
    this.factories.set(code, factory);
    this.instances.delete(code);
  }

  has(countryCode: string): boolean {
    return this.factories.has(normalizeCountryCode(countryCode));
  }

  countries(): readonly string[] {
    return [...this.factories.keys()].sort();
  }

  /** The calculator for a country; built once per registry and reused because calculators are stateless. */
  forCountry(countryCode: string): Result<TaxCalculator, DomainError> {
    const code = normalizeCountryCode(countryCode);
    const cached = this.instances.get(code);
    if (cached) return ok(cached);
    const factory = this.factories.get(code);
    if (!factory) return err(TaxErrors.RegimeNotRegistered({ countryCode: code }));
    const instance = factory();
    this.instances.set(code, instance);
    return ok(instance);
  }
}

export function normalizeCountryCode(countryCode: string): string {
  return countryCode.trim().toUpperCase();
}
