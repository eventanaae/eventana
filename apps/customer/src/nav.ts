/**
 * Browser history for the in-app booking flow.
 *
 * The site is a single page: screens and checkout steps are React state, not
 * URLs. Before this, nothing was ever pushed onto the browser history, so the
 * phone's Back button (or a swipe back) left eventanauae.com from any step.
 *
 * Now every screen, and every checkout wizard step, is its own history entry
 * (same URL, different `history.state`). Back walks the customer one step back
 * through the flow; Forward works too. The address bar never changes, so
 * prerendered landing pages, canonical URLs and deep links are untouched.
 */

export interface NavState {
  /** Screen id (see `Screen` in App.tsx). */
  evS: string;
  /** Checkout wizard step (1..6), only on checkout entries. */
  evSt?: number;
  /** The screen/step of the entry this one was pushed on top of. */
  evPrev?: string;
}

function current(): NavState | null {
  try {
    const s = history.state as Partial<NavState> | null;
    return s && typeof s.evS === 'string' ? (s as NavState) : null;
  } catch {
    return null;
  }
}

function key(screen: string, step?: number): string {
  return step === undefined ? screen : `${screen}:${step}`;
}

/** The flow position stored on the current history entry, if any. */
export function navState(): NavState | null {
  return current();
}

/**
 * Make the current history entry describe `screen` (and `step`).
 *
 * - Same position already recorded: nothing to do (also the case right after a
 *   popstate, so going Back never pushes a new entry).
 * - No position recorded yet (first load, or a deep link just cleared the
 *   query): record it on this entry instead of adding one.
 * - The entry is this screen without a step yet: add the step to it.
 * - Otherwise: push a new entry, so Back returns here.
 */
export function syncHistory(screen: string, step?: number, opts: { replace?: boolean } = {}): void {
  try {
    const cur = current();
    if (cur && cur.evS === screen && (step === undefined || cur.evSt === step)) return;
    if (!cur || opts.replace || (cur.evS === screen && cur.evSt === undefined)) {
      history.replaceState({ ...(history.state ?? {}), evS: screen, evSt: step, evPrev: cur?.evPrev }, '');
      return;
    }
    history.pushState({ evS: screen, evSt: step, evPrev: key(cur.evS, cur.evSt) } satisfies NavState, '');
  } catch {
    /* file:// or a locked-down webview: in-app navigation still works */
  }
}

/**
 * An in-app "Back" control: when the entry under this one is exactly where the
 * button leads (`screen`, and `step` if given), go back through the browser
 * history instead of pushing a duplicate entry. That keeps the phone's Back
 * button and the on-screen Back in step. Returns true when it did so (the
 * popstate listener then switches the screen/step); false means the caller
 * should navigate normally.
 */
export function navBack(screen: string, step?: number): boolean {
  const cur = current();
  if (!cur?.evPrev) return false;
  const prev = cur.evPrev;
  const matches = step === undefined ? prev === screen || prev.startsWith(`${screen}:`) : prev === key(screen, step);
  if (!matches) return false;
  try {
    history.back();
    return true;
  } catch {
    return false;
  }
}
