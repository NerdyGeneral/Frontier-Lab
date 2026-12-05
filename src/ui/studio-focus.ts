/** Shared focus handoff for a retained workspace, its inner scrollers and reviews. */
const SCROLLABLE = /^(auto|scroll|overlay)$/;
const CLIPS = /^(auto|scroll|overlay|hidden|clip)$/;

export function isStudioFocusTarget(element: HTMLElement | null | undefined): element is HTMLElement {
  if (!element?.isConnected || element.closest('[hidden], [inert], [aria-hidden="true"]') || element.matches(':disabled')) return false;
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement && !parent.open && !parent.querySelector(':scope > summary')?.contains(element)) return false;
  }
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
}

function portEdges(element: HTMLElement, box = element.getBoundingClientRect()) {
  const left = box.left + element.clientLeft, top = box.top + element.clientTop;
  return { top, bottom: top + element.clientHeight, left, right: left + element.clientWidth };
}

/** Read true visibility through every clipping ancestor, including a bounded table or detail pane. */
export function isStudioTargetInView(target: HTMLElement, boundary: HTMLElement): boolean {
  const box = target.getBoundingClientRect(), viewport = window.visualViewport;
  let top = viewport?.offsetTop ?? 0, left = viewport?.offsetLeft ?? 0;
  let bottom = top + (viewport?.height ?? window.innerHeight), right = left + (viewport?.width ?? window.innerWidth);
  for (let parent = target.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const port = portEdges(parent);
    if (parent === boundary || CLIPS.test(style.overflowY)) { top = Math.max(top, port.top); bottom = Math.min(bottom, port.bottom); }
    if (parent === boundary || CLIPS.test(style.overflowX)) { left = Math.max(left, port.left); right = Math.min(right, port.right); }
    if (parent === boundary) break;
  }
  return box.top >= top - 1 && box.left >= left - 1 && box.bottom <= bottom + 1 && box.right <= right + 1;
}

/** The closest clipped viewport moves first. Outer owners only move when the
 * target still lies outside them, so inspector navigation does not jump the page. */
export function focusStudioTarget(target: HTMLElement | null | undefined, block: ScrollLogicalPosition = 'nearest'): boolean {
  if (!isStudioFocusTarget(target)) return false;
  target.focus({ preventScroll: true });
  for (let parent = target.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const vertical = SCROLLABLE.test(style.overflowY) && parent.scrollHeight > parent.clientHeight;
    const horizontal = SCROLLABLE.test(style.overflowX) && parent.scrollWidth > parent.clientWidth;
    if (!vertical && !horizontal) continue;
    const port = portEdges(parent), box = target.getBoundingClientRect();
    const pinnedFocus = target.closest('[data-studio-pinned-tabs]') !== null;
    const inset = pinnedFocus ? 0 : Number.parseFloat(style.scrollPaddingTop) || 0;
    const top = port.top + inset + 4, bottom = port.bottom - 4;
    const deltaY = vertical ? box.top < top ? box.top - top : box.bottom > bottom
      ? (box.height >= bottom - top || block === 'start' ? box.top - top : box.bottom - bottom) : 0 : 0;
    const deltaX = horizontal ? box.left < port.left + 4 ? box.left - port.left - 4
      : box.right > port.right - 4 ? box.right - port.right + 4 : 0 : 0;
    if (deltaX || deltaY) parent.scrollBy({ top: deltaY, left: deltaX, behavior: 'instant' });
  }
  if (!target.closest('.studio-task-surface[data-mode="dialog"]')) {
    const box = target.getBoundingClientRect();
    const viewport = window.visualViewport, top = viewport?.offsetTop ?? 0;
    if (box.top < top || box.bottom > top + (viewport?.height ?? window.innerHeight)) {
      target.scrollIntoView({ block: box.height > (viewport?.height ?? window.innerHeight) ? 'start' : block, inline: 'nearest', behavior: 'instant' });
    }
  }
  return true;
}
