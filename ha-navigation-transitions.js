/**
 * Home Assistant — Navigation slide transitions (unofficial)
 *
 * Adds iOS-style slide transitions when tapping a Lovelace card with a
 * `navigate` action, and a reverse slide when tapping the dashboard back
 * arrow. Active only on narrow (mobile) viewports — when the sidebar is
 * docked beside the content (desktop), navigations remain instant.
 *
 * Install (manual):
 *   1. Drop this file in `<config>/www/ha-navigation-transitions.js`.
 *   2. Add to `configuration.yaml`:
 *        frontend:
 *          extra_module_url:
 *            - /local/ha-navigation-transitions.js
 *   3. Restart Home Assistant, hard-refresh the frontend.
 */

(() => {
  if (window.__haNavigationTransitionsLoaded) return;
  window.__haNavigationTransitionsLoaded = true;

  // ---------------------------------------------------------------------------
  // Config
  // ---------------------------------------------------------------------------
  const NARROW_LAYOUT_QUERY = "(max-width: 870px)";
  const PENDING_TIMEOUT_MS = 250;
  const DURATION_MS = 250;
  const EASING = "cubic-bezier(0.32, 0.72, 0, 1)";
  const PARALLAX_OFFSET = "30%";

  // ---------------------------------------------------------------------------
  // CSS — slide keyframes + ::view-transition-* rules, scoped via a data-attr
  // on the root element so the rules only fire when this module triggered the
  // transition.
  // ---------------------------------------------------------------------------
  const style = document.createElement("style");
  style.textContent = `
    @keyframes ha-nav-slide-out-to-left {
      to { transform: translateX(-${PARALLAX_OFFSET}); }
    }
    @keyframes ha-nav-slide-in-from-right {
      from { transform: translateX(100%); }
    }
    @keyframes ha-nav-slide-out-to-right {
      to { transform: translateX(100%); }
    }
    @keyframes ha-nav-slide-in-from-left {
      from { transform: translateX(-${PARALLAX_OFFSET}); }
    }

    :root[data-ha-nav-transition]::view-transition-old(root),
    :root[data-ha-nav-transition]::view-transition-new(root) {
      animation-duration: ${DURATION_MS}ms;
      animation-timing-function: ${EASING};
    }

    :root[data-ha-nav-transition="forward"]::view-transition-new(root) {
      animation-name: ha-nav-slide-in-from-right;
      z-index: 2;
    }
    :root[data-ha-nav-transition="forward"]::view-transition-old(root) {
      animation-name: ha-nav-slide-out-to-left;
      z-index: 1;
    }
    :root[data-ha-nav-transition="back"]::view-transition-old(root) {
      animation-name: ha-nav-slide-out-to-right;
      z-index: 2;
    }
    :root[data-ha-nav-transition="back"]::view-transition-new(root) {
      animation-name: ha-nav-slide-in-from-left;
      z-index: 1;
    }

    @media (prefers-reduced-motion: reduce) {
      :root[data-ha-nav-transition]::view-transition-old(root),
      :root[data-ha-nav-transition]::view-transition-new(root) {
        animation-duration: 1ms;
      }
    }
  `;
  document.head.append(style);

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  const isNarrow = () => window.matchMedia(NARROW_LAYOUT_QUERY).matches;
  const isSupported = () =>
    typeof document.startViewTransition === "function" && isNarrow();

  /**
   * Wrap a synchronous DOM-affecting `fn` (typically the original
   * pushState/replaceState) in a view transition.
   *
   * IMPORTANT: `fn` runs synchronously *before* `startViewTransition` is
   * called. We can't run it inside the API's callback, because the
   * callback is invoked asynchronously — and Home Assistant's `navigate()`
   * fires `location-changed` synchronously right after `pushState` returns.
   * If we deferred `pushState`, HA's router would read the old URL and the
   * navigation would silently fail (requiring a second tap).
   *
   * Sequence:
   *   1. fn() runs sync → URL changes; DOM is still old (HA hasn't reacted).
   *   2. startViewTransition() captures the "before" snapshot (old DOM).
   *   3. We return; HA's `fireEvent("location-changed")` runs sync after.
   *   4. HA's listener mutates state; Lit re-renders on its microtask queue.
   *   5. Next frame: API takes "after" snapshot — DOM is now new.
   *   6. Animation plays.
   */
  const withTransition = (fn, direction) => {
    if (!isSupported()) {
      fn();
      return;
    }
    const root = document.documentElement;
    fn();
    root.dataset.haNavTransition = direction;
    let transition;
    try {
      // Empty callback — the DOM mutation was done above. The API will
      // capture the "after" snapshot on the next render frame, by which
      // time HA's location-changed listener and Lit's render microtasks
      // have flushed.
      transition = document.startViewTransition(() => {});
    } catch (err) {
      delete root.dataset.haNavTransition;
      // eslint-disable-next-line no-console
      console.warn("[ha-nav-transitions] startViewTransition failed", err);
      return;
    }
    const cleanup = () => {
      delete root.dataset.haNavTransition;
    };
    transition.finished.then(cleanup, cleanup);
  };

  // ---------------------------------------------------------------------------
  // Pending direction — set by click capture, consumed by the next pushState
  // or replaceState. Cleared on a short timeout so a stale flag never
  // affects an unrelated navigation.
  // ---------------------------------------------------------------------------
  let pendingDirection = null;
  let pendingTimer = null;

  const setPending = (direction) => {
    pendingDirection = direction;
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => {
      pendingDirection = null;
    }, PENDING_TIMEOUT_MS);
  };

  const consumePending = () => {
    const direction = pendingDirection;
    pendingDirection = null;
    clearTimeout(pendingTimer);
    return direction;
  };

  // ---------------------------------------------------------------------------
  // Forward detection — any click whose composed path crosses a Lovelace card
  // (HUI-*-CARD) whose tap_action is "navigate".
  // ---------------------------------------------------------------------------
  const isCardWithNavigateAction = (path) => {
    for (const el of path) {
      const tag = el.tagName;
      if (typeof tag !== "string") continue;
      if (!tag.startsWith("HUI-") || !tag.endsWith("-CARD")) continue;
      const config = el._config || el.config || el.__config;
      const tap = config?.tap_action;
      if (tap?.action === "navigate" && tap.navigation_path) return true;
    }
    return false;
  };

  // ---------------------------------------------------------------------------
  // Back detection — any click on an ha-icon-button inside a hui-root. Used
  // because hui-root's only navigating icon-button click handler is the back
  // arrow (`_goBack`). Other icon-buttons (menu, voice, edit) don't navigate,
  // so a stray pending="back" simply expires harmlessly.
  // ---------------------------------------------------------------------------
  const isInsideHuiRoot = (path) =>
    path.some((el) => el.tagName === "HUI-ROOT");
  const isIconButtonClick = (path) =>
    path.some((el) => el.tagName === "HA-ICON-BUTTON");

  document.addEventListener(
    "click",
    (ev) => {
      const path = ev.composedPath();
      if (isCardWithNavigateAction(path)) {
        setPending("forward");
        return;
      }
      if (isInsideHuiRoot(path) && isIconButtonClick(path)) {
        setPending("back");
      }
    },
    { capture: true }
  );

  // ---------------------------------------------------------------------------
  // Patch history.pushState / replaceState — these are what HA's navigate()
  // calls internally. The "after" snapshot is captured by the View Transitions
  // API on the next paint, by which time HA's `location-changed` event has
  // fired (synchronously, right after pushState) and Lit's render microtasks
  // have flushed.
  // ---------------------------------------------------------------------------
  const origPushState = history.pushState.bind(history);
  const origReplaceState = history.replaceState.bind(history);

  const wrapHistoryMethod = (orig) =>
    function (...args) {
      const direction = consumePending();
      if (direction && isSupported()) {
        withTransition(() => orig(...args), direction);
      } else {
        orig(...args);
      }
    };

  history.pushState = wrapHistoryMethod(origPushState);
  history.replaceState = wrapHistoryMethod(origReplaceState);
})();
