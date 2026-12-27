import { createContext, use, type ReactNode } from 'react';
import { type AppContainer } from '@/lib/container';
import { useContainer } from '@/providers/ContainerProvider';
import { createContainerSources, type CustomerSources } from './sources';

const CustomerSourcesContext = createContext<CustomerSources | null>(null);

/** Overrides the ports for a subtree (tests and previews pass in-memory sources). */
export function CustomerSourcesProvider({
  sources,
  children,
}: {
  readonly sources: CustomerSources;
  readonly children: ReactNode;
}) {
  return <CustomerSourcesContext value={sources}>{children}</CustomerSourcesContext>;
}

/** One binding per container: the ports hold no state, so every screen can share them. */
const bound = new WeakMap<AppContainer, CustomerSources>();

function sourcesFor(container: AppContainer): CustomerSources {
  const existing = bound.get(container);
  if (existing !== undefined) return existing;
  const created = createContainerSources(container);
  bound.set(container, created);
  return created;
}

/** The customer data ports: an injected set when present, otherwise the container's. */
export function useCustomerSources(): CustomerSources {
  const injected = use(CustomerSourcesContext);
  const container = useContainer();
  return injected ?? sourcesFor(container);
}
