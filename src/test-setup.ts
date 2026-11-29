// jsdom lacks the layout APIs that popover and command menus reach for on mount.
// Guarded because the same setup file runs for the Node-side test projects too.
if (typeof window !== 'undefined') {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  Element.prototype.scrollIntoView ??= function scrollIntoView(): void {}
}
