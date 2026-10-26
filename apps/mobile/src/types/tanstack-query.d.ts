import '@tanstack/react-query';

/**
 * Query metadata the app understands. `persist: false` keeps a query out of the offline cache
 * snapshot (sensitive or non-JSON data); everything else that succeeded is persisted.
 */
declare module '@tanstack/react-query' {
  interface Register {
    queryMeta: { readonly persist?: boolean };
  }
}
