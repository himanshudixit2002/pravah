/**
 * ISO 4217 currencies. India first; others register through `Currency.register` without code changes elsewhere.
 */
export interface CurrencyDefinition {
  readonly code: string;
  readonly minorUnits: number;
  readonly symbol: string;
  readonly name: string;
}

const BUILT_IN: readonly CurrencyDefinition[] = [
  { code: 'INR', minorUnits: 2, symbol: '₹', name: 'Indian Rupee' },
  { code: 'USD', minorUnits: 2, symbol: '$', name: 'US Dollar' },
  { code: 'EUR', minorUnits: 2, symbol: '€', name: 'Euro' },
  { code: 'GBP', minorUnits: 2, symbol: '£', name: 'Pound Sterling' },
  { code: 'AED', minorUnits: 2, symbol: 'د.إ', name: 'UAE Dirham' },
  { code: 'SGD', minorUnits: 2, symbol: 'S$', name: 'Singapore Dollar' },
  { code: 'JPY', minorUnits: 0, symbol: '¥', name: 'Japanese Yen' },
  { code: 'KWD', minorUnits: 3, symbol: 'د.ك', name: 'Kuwaiti Dinar' },
];

export type CurrencyCode = string;

export class Currency implements CurrencyDefinition {
  private static readonly registry = new Map<string, Currency>();

  private constructor(
    readonly code: string,
    readonly minorUnits: number,
    readonly symbol: string,
    readonly name: string,
  ) {}

  static register(definition: CurrencyDefinition): Currency {
    const code = definition.code.toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) throw new RangeError(`Invalid ISO 4217 code: ${definition.code}`);
    if (definition.minorUnits < 0 || definition.minorUnits > 4)
      throw new RangeError('minorUnits must be 0..4');
    const currency = new Currency(code, definition.minorUnits, definition.symbol, definition.name);
    Currency.registry.set(code, currency);
    return currency;
  }

  static get(code: CurrencyCode): Currency {
    const found = Currency.registry.get(code.toUpperCase());
    if (!found) throw new RangeError(`Unknown currency: ${code}`);
    return found;
  }

  static isKnown(code: unknown): code is CurrencyCode {
    return typeof code === 'string' && Currency.registry.has(code.toUpperCase());
  }

  static all(): readonly Currency[] {
    return [...Currency.registry.values()];
  }

  static get INR(): Currency {
    return Currency.get('INR');
  }

  /** The smallest representable amount in major units, e.g. "0.01" for INR. */
  get minorUnitFactor(): bigint {
    return 10n ** BigInt(this.minorUnits);
  }

  equals(other: Currency): boolean {
    return this.code === other.code;
  }

  toJSON(): string {
    return this.code;
  }

  toString(): string {
    return this.code;
  }

  static {
    for (const def of BUILT_IN) Currency.register(def);
  }
}
