import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
// Tarayıcı dışı ortam için en küçük canvas taklidi (prosedürel dokular için)
const ctx = new Proxy({}, {
  get(_, k) {
    if (k === 'createImageData') return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => ({ addColorStop() {} });
    return () => {};
  },
  set() { return true; },
});
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
