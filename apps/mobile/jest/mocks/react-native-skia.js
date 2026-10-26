/**
 * Jest stand-in for @shopify/react-native-skia (mapped in jest.config.js). Every export, and every
 * property or call result of an export, is the same no-op proxy, so the design system's Skia
 * components import cleanly without CanvasKit. Tests never render those components.
 */
const stub = new Proxy(
  function skiaStub() {
    return undefined;
  },
  {
    get: (_target, key) => (key === 'then' || typeof key === 'symbol' ? undefined : stub),
    apply: () => stub,
    construct: () => stub,
  },
);

module.exports = stub;
