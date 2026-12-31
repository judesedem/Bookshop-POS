// Purpose: A raised "pill" that glides to whichever item in a group is active (navigation bars,
// tab strips, chip filters, theme picker), so switching tabs feels connected instead of jumping.
//
// How it works: the hook watches its container for class changes, size changes and window resizes,
// measures the child with `.is-active` and positions one absolutely-placed indicator behind it.
// The first placement is instant (no slide in from the corner); later moves are animated by CSS.
// If nothing is active, or measuring is not possible, no indicator is drawn and the active item
// keeps its own background (see `.has-pill` in the styles), so the UI never loses its highlight.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Sliding pill for a group of items.
 *
 * @returns {{
 *   ref: import('react').RefObject<HTMLElement>,
 *   indicator: import('react').ReactNode,
 *   hasPill: boolean,
 * }} Attach `ref` to the container, render `indicator` as its first child and add the
 *   `has-pill` class to the container when `hasPill` is true.
 */
export function useSlidingPill() {
  const ref = useRef(null);
  const [box, setBox] = useState(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return undefined;
    const measure = () => {
      const active = container.querySelector(':scope > .is-active');
      if (!active || active.offsetWidth === 0) {
        setBox((prev) => (prev === null ? prev : null));
        return;
      }
      const next = {
        x: active.offsetLeft,
        y: active.offsetTop,
        w: active.offsetWidth,
        h: active.offsetHeight,
      };
      setBox((prev) =>
        prev && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h
          ? prev
          : next,
      );
    };
    measure();

    // Why: Items change size when labels load fonts, the sidebar collapses or the window resizes.
    // Measuring happens straight away in the observer callbacks (not in an animation frame) so the
    // pill starts moving the moment the selection changes, even if the browser delays frames.
    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    const observeChildren = () => {
      if (!resizeObserver) return;
      resizeObserver.observe(container);
      for (const child of container.children) {
        // Why: Skip the pill itself so resizing it never re-triggers a measurement.
        if (!child.classList.contains('pill-indicator')) resizeObserver.observe(child);
      }
    };
    observeChildren();

    // Why: The active item changes by class (router links, buttons), so watch class changes.
    const mutationObserver = new MutationObserver(() => {
      observeChildren();
      measure();
    });
    mutationObserver.observe(container, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class'],
    });

    let disposed = false;
    const remeasure = () => {
      if (!disposed) measure();
    };
    window.addEventListener('resize', remeasure);
    document.fonts?.ready?.then(remeasure).catch(() => {});

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('resize', remeasure);
    };
  }, []);

  // Turn on the slide animation only after the first placement has been painted.
  useEffect(() => {
    if (!box || ready) return undefined;
    const id = setTimeout(() => setReady(true), 60);
    return () => clearTimeout(id);
  }, [box, ready]);

  const indicator = box ? (
    <span
      className={ready ? 'pill-indicator is-ready' : 'pill-indicator'}
      style={{ width: box.w, height: box.h, transform: `translate(${box.x}px, ${box.y}px)` }}
      aria-hidden
    />
  ) : null;

  return { ref, indicator, hasPill: Boolean(box) };
}
