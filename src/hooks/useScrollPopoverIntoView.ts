import { useEffect, type RefObject } from "react";

/**
 * The date and traveller popovers open BELOW their trigger. On the home page (the form sits at the bottom of the first screen)
 * and on a phone, that put most of the calendar under the fold: measured on the production build at 375x812, `/flights` opens
 * the calendar at y=678..948 in an 812px viewport, and on `/` at 1440x900 it opens at y=762..1086 - so the last rows of days
 * (and the month arrows' neighbours) were off screen until the visitor noticed and scrolled.
 *
 * When a popover opens and its bottom edge is past the viewport (or behind the cookie notice, while that is open), scroll the page just far enough to show it, but
 * never so far that the trigger itself would slide under the sticky header. Measured again whenever the popover changes size: the calendar's code arrives after
 * the popover opens, so one measurement at opening sees a popover that is still too short. Honours `prefers-reduced-motion` (instant instead of smooth).
 * Nothing happens when the popover already fits, so desktop layouts that have room are unchanged.
 */
export function useScrollPopoverIntoView(containerRef: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    if (!open) return;
    let observer: ResizeObserver | undefined;
    let release: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      const container = containerRef.current;
      const popover = container?.querySelector<HTMLElement>('[role="dialog"]');
      if (!container || !popover) return;
      const reveal = () => {
        const margin = 16;
        const notice = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--cookie-banner-h")) || 0;
        const overflow = popover.getBoundingClientRect().bottom - (window.innerHeight - notice - margin);
        if (overflow <= 0) return;
        const room = Math.max(0, container.getBoundingClientRect().top - 96); // 96 = sticky header + breathing room
        const delta = Math.min(overflow, room);
        if (delta <= 0) return;
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollBy({ top: delta, behavior: reduce ? "auto" : "smooth" });
      };
      // A ResizeObserver also reports the size it finds when it starts, so this covers the opening itself.
      observer = new ResizeObserver(reveal);
      observer.observe(popover);
      // From the visitor's first touch, click or key inside the popover it stays where it is: months differ in height, and moving the page while someone pages
      // through them would move the arrow from under their finger.
      const stop = () => observer?.disconnect();
      popover.addEventListener("pointerdown", stop, true);
      popover.addEventListener("keydown", stop, true);
      release = () => {
        popover.removeEventListener("pointerdown", stop, true);
        popover.removeEventListener("keydown", stop, true);
      };
    });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      release?.();
    };
  }, [containerRef, open]);
}
