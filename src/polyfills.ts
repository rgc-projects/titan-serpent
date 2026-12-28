// Legacy Chromium 70–79 / iOS Safari 13 runtime polyfills (imported first in shell entrypoints)
/* eslint-disable @typescript-eslint/no-explicit-any */
if (typeof globalThis === 'undefined') {
  const g: any = typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : {};
  g.globalThis = g;
}

if (typeof Object.fromEntries !== 'function') {
  Object.fromEntries = function fromEntries<T = any>(entries: Iterable<readonly [PropertyKey, T]>): { [k: string]: T } {
    const out: Record<PropertyKey, T> = {};
    for (const [k, v] of entries) {
      out[k] = v;
    }
    return out;
  };
}

if (typeof Array.prototype.flat !== 'function') {
  Object.defineProperty(Array.prototype, 'flat', {
    configurable: true,
    writable: true,
    value: function flat(this: unknown[], depth = 1): unknown[] {
      const res: unknown[] = [];
      const flatten = (arr: unknown[], d: number) => {
        for (let i = 0; i < arr.length; i += 1) {
          if (!(i in arr)) continue;
          const item = arr[i];
          if (Array.isArray(item) && d > 0) flatten(item, d - 1);
          else res.push(item);
        }
      };
      flatten(this, Number.isNaN(Number(depth)) ? 0 : Number(depth));
      return res;
    },
  });
}

if (typeof Array.prototype.flatMap !== 'function') {
  Object.defineProperty(Array.prototype, 'flatMap', {
    configurable: true,
    writable: true,
    value: function flatMap(this: unknown[], fn: (v: unknown, i: number, a: unknown[]) => unknown, thisArg?: unknown): unknown[] {
      const out: unknown[] = [];
      for (let i = 0; i < this.length; i += 1) {
        if (!(i in this)) continue;
        const mapped = fn.call(thisArg, this[i], i, this);
        if (Array.isArray(mapped)) out.push(...mapped);
        else out.push(mapped);
      }
      return out;
    },
  });
}
