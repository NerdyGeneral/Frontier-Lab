/** Runs `reveal` after the shell's own navigation frame, which scrolls the page to the top
 * (on a phone that scroll is the window's). Returns a cancel function for an effect cleanup. */
export function afterNavigation(reveal: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  let inner = 0;
  const outer = window.requestAnimationFrame(() => { inner = window.requestAnimationFrame(reveal); });
  return () => { window.cancelAnimationFrame(outer); window.cancelAnimationFrame(inner); };
}
