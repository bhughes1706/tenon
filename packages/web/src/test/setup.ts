// Browser APIs jsdom lacks, for every web test. The designer screen measures its stage with a
// ResizeObserver and asks matchMedia about reduced motion and phone widths; Radix's popovers use
// both too. A test that needs a media query to match replaces window.matchMedia itself.

class NoResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = NoResizeObserver as unknown as typeof ResizeObserver
}

// The designer chunk holds the classic three.js designer too. Under Node, @react-three/fiber's
// CommonJS build loads three's CommonJS copy beside the ES one the app imports, and three warns
// that there are two. The app's bundle has one; this one warning is dropped, nothing else.
const TWO_THREES = 'WARNING: Multiple instances of Three.js being imported.'
const warn = console.warn.bind(console)
console.warn = (...args: unknown[]) => {
  if (args.length === 1 && args[0] === TWO_THREES) return
  warn(...args)
}

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList
}
