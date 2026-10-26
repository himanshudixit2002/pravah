import { createContext, use, type ReactNode } from 'react';
import { type AppContainer } from '../lib/container';

const ContainerContext = createContext<AppContainer | null>(null);

/** Makes the composition root available to screens; tests pass an in-memory container. */
export function ContainerProvider({
  container,
  children,
}: {
  readonly container: AppContainer;
  readonly children: ReactNode;
}) {
  return <ContainerContext value={container}>{children}</ContainerContext>;
}

/** The app's adapters and use cases. Screens call use cases through this, never adapters. */
export function useContainer(): AppContainer {
  const container = use(ContainerContext);
  if (container === null) {
    throw new Error('useContainer must be used inside <ContainerProvider>');
  }
  return container;
}
