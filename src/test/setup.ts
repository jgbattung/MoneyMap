// Test setup file
// @testing-library/jest-dom is not installed; vitest's built-in matchers are used instead.

// Node 25+ defines a native localStorage/sessionStorage getter (undefined without --localstorage-file) that shadows happy-dom's.
if (typeof document !== 'undefined') {
  const doc = document as unknown as Record<symbol, Window>;
  const sym = Object.getOwnPropertySymbols(doc).find((s) => s.description === 'defaultView');
  const win = sym ? doc[sym] : undefined;
  if (win) {
    for (const name of ['localStorage', 'sessionStorage'] as const) {
      Object.defineProperty(globalThis, name, { value: win[name], configurable: true, writable: true });
    }
  }
}
