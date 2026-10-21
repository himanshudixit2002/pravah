import { describe } from 'vitest';

/**
 * Shared contract suites: an adapter passes the same suite as the in-memory fake for its port, which is
 * how Liskov substitution is proven. Usage:
 *
 *   describeContract('PaymentGateway', () => new MockGateway(), paymentGatewayContract)
 */
export type ContractSuite<T> = (factory: () => T | Promise<T>) => void;

export function describeContract<T>(
  portName: string,
  factory: () => T | Promise<T>,
  suite: ContractSuite<T>,
  adapterName = 'adapter',
): void {
  describe(`${portName} contract (${adapterName})`, () => {
    suite(factory);
  });
}
