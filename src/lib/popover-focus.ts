import type { FocusEvent } from "react";

// Keyboard behaviour of a pop-up that belongs to a form field (airport list, calendar, travellers).

/**
 * For the `onBlur` of the element that wraps the field and its pop-up: closes the pop-up when focus moves on to something outside it. When there is no next
 * element nothing happens - that is a click on something that takes no focus (Safari does not focus a clicked button), which the outside-click handler decides.
 */
export function closeOnFocusLeaving(close: () => void) {
  return (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && !event.currentTarget.contains(next)) close();
  };
}

/** Call before closing: focus that is inside the pop-up goes back to its button, instead of being dropped to the top of the page when the pop-up becomes inert. */
export function returnFocusToTrigger(container: HTMLElement | null, trigger: HTMLElement | null) {
  const active = document.activeElement;
  if (trigger && active !== trigger && container?.contains(active)) trigger.focus({ preventScroll: true });
}
