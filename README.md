# ha-navigation-transitions

Unofficial Home Assistant frontend module that adds iOS-style slide
transitions to Lovelace dashboards.

- **Forward slide** when tapping a Lovelace card whose `tap_action` is
  `navigate`.
- **Back slide** when tapping the back arrow on a dashboard view (covers
  configured `back_path` / `backPath` and prefix-fallback paths; the
  `history.back()` branch is intentionally instant — animating it cleanly
  requires waiting on `popstate`, which freezes the UI).
- **Mobile-only** — active only when the viewport matches
  `(max-width: 870px)`. On desktop with the docked sidebar, navigation is
  unchanged.
- Respects `prefers-reduced-motion`.
- No-op on browsers without the View Transitions API (Chrome/Edge 111+,
  Safari 18+).

## Install

### Manual

1. Copy `ha-navigation-transitions.js` to your Home Assistant config:
   ```
   <config>/www/ha-navigation-transitions.js
   ```
2. Add to `configuration.yaml`:
   ```yaml
   frontend:
     extra_module_url:
       - /local/ha-navigation-transitions.js
   ```
3. Restart Home Assistant and hard-refresh the frontend (clear the
   service worker cache if needed).

### HACS

Not registered yet. Add this repo as a custom repository (Frontend
category) once published.

## How it works

The module patches `history.pushState` / `history.replaceState` and uses
the View Transitions API to wrap the DOM mutation. A capturing click
listener on `document` watches for two patterns and tags the next
navigation accordingly:

- A click whose composed path crosses a `HUI-*-CARD` whose
  `tap_action.action === "navigate"` → tag the next `pushState` /
  `replaceState` as **forward**.
- A click whose composed path crosses an `HA-ICON-BUTTON` inside a
  `HUI-ROOT` → tag the next history change as **back**. (Other icon
  buttons in the toolbar — menu, voice, edit — don't navigate, so a
  stray tag simply expires after 250 ms with no effect.)

CSS is injected into `document.head` and scoped via a
`data-ha-nav-transition` attribute on `<html>` so the animations only
fire when this module triggered the transition.

## Limitations

- Detection relies on Home Assistant's internal element names
  (`HUI-*-CARD`, `HA-ICON-BUTTON`, `HUI-ROOT`) and on the card config
  shape (`_config.tap_action`). A frontend refactor on the HA side may
  silently break this module.
- Browser back / swipe back / sidebar / panel switches / settings are
  unchanged (no slide).
- View transitions only animate same-document navigations.

## Tweaking

Open the file and edit the constants at the top:

| Constant            | Default                            | Effect |
| ------------------- | ---------------------------------- | ------ |
| `NARROW_LAYOUT_QUERY` | `(max-width: 870px)`            | When transitions are active |
| `DURATION_MS`       | `250`                              | Animation length |
| `EASING`            | `cubic-bezier(0.32, 0.72, 0, 1)`   | Animation curve |
| `PARALLAX_OFFSET`   | `30%`                              | How far the "static" layer drifts |
| `PENDING_TIMEOUT_MS`| `250`                              | Click → history.pushState debounce window |
