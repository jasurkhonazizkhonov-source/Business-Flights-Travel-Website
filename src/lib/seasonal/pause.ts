// The visitor's "pause" choice for the seasonal decoration, shared by the footer control and the decoration itself. Held in memory only: it lasts while the
// page is open (including moving between pages of the site) and is forgotten on a reload. Nothing is stored on the visitor's device, so the Cookie Policy's
// account of what the site stores stays true.

let paused = false;
const listeners = new Set<() => void>();

export const isSeasonalPaused = () => paused;

export function toggleSeasonalPaused(): void {
  paused = !paused;
  listeners.forEach((listener) => listener());
}

export function subscribeSeasonalPaused(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
