# 54 — Touch + responsive (U8)

No upstream source. OpenTTD is a desktop program with mouse and keyboard: it has
no touch input path, no pinch gesture and no responsive layout. This phase is
therefore **all** our own design, and the whole document is the specification
rather than a port — the Roadmap v4 U8 card lists it under "SOTA additions"
alongside the command palette (`docs/DESIGN_SPEC.md:53`).

What the phase *does* inherit from upstream is the set of actions the gestures
must reach: the same pan / zoom / orbit the mouse path already drives
(`camera.ts`), the same tool FSM a mouse drag drives (spec 31 §3-4), and the same
window stack pointer routing (spec 30 §7, spec 47 §1).

---

## 1. Why Pointer Events

The camera and the pix canvas both listen for `mousedown`/`mousemove`/`mouseup`.
Browsers synthesise those from a single touch, so a one-finger drag already pans
by accident — but only one finger, with a ~300 ms delay, and no second-touch
information at all. Pointer Events (`pointerdown`/`pointermove`/`pointerup`,
`pointerType`, `pointerId`) deliver mouse, touch and pen through one path with
per-contact ids, which is what a pinch needs.

The migration rule is: **the pointer path replaces the mouse path**, rather than
running beside it. Listening to both means every touch is handled twice.

## 2. Gesture model

State is the set of active contacts, keyed by `pointerId`:

```
0 contacts   idle
1 contact    drag   → pan (or orbit with the modifier, as the mouse does)
2 contacts   pinch  → zoom by the distance ratio, pan by the midpoint delta
3+           ignored (the extra contacts do not disturb the active gesture)
```

`GestureTracker` is that state machine, pure over `{id, x, y}` contacts:

- `down` adds a contact. Going 1 → 2 **starts a pinch**, recording the initial
  distance and midpoint; the pan in progress ends without committing.
- `move` updates a contact and returns what changed: for a drag, the delta since
  the last move; for a pinch, the `scale` (current distance / start distance)
  and the midpoint delta.
- `up` removes a contact. Going 2 → 1 **ends the pinch** and re-arms a drag from
  the remaining contact, so lifting one finger does not teleport the view.

Two properties make it behave, and both are pinned by the oracle:

1. **The scale is relative to the pinch start, not the previous move.** A
   per-move ratio accumulates float error across a long gesture and drifts.
2. **Lifting one finger of two re-bases the drag.** Without it the remaining
   finger's next `move` reports a delta measured from a position it never had,
   and the camera jumps by the distance between the two fingers.

`PINCH_DEADZONE` (0.02) suppresses the scale jitter of two nominally-still
fingers, and `TAP_SLOP` (8 px) / `TAP_MS` (250) classify a contact that moved
little and left quickly as a **tap** rather than a drag — that is what lets a
touch user click a widget without the pix canvas treating it as a zero-length
drag.

## 3. Camera mapping

- **Drag** → `panScreen(-dx, -dy)`, the mouse path's own call.
- **Pinch** → `distance = startDistance / scale`, clamped by `setLimits`.
  Dividing by the scale is what makes fingers-apart zoom *in*.
- **Pinch midpoint drift** → `panScreen`, so a pinch can move the view as it
  zooms, which is what makes two-finger navigation feel direct.

## 4. Responsive layout

Three breakpoints, driven by CSS on the existing classes:

```
wide     ≥ 1100px   the full menubar and status bar
tablet   ≥ 700px    menu labels hidden, icons only; status bar drops the fps
narrow   < 700px    menubar collapses to a single ☰ button opening a sheet
```

`layoutMode` is the pure classifier. The menubar's overflow is the one piece of
structure: below the narrow breakpoint the menu heads move into a vertical sheet
rather than shrinking, because five dropdowns cannot share 600px with the
pause/speed controls.

Windows are already draggable and clamp their caption on screen (spec 47 §2), so
a narrow viewport does not lose them; `EnsureVisibleCaption` runs on the resize
that changes the mode.

## 5. Deferred, documented

- **Drag-build on touch** works through the same tool FSM (a one-finger drag is
  a drag), but there is no long-press equivalent for right-click-to-cancel. Touch
  users cancel with the `tool.cancel` command (Esc on a keyboard, the toolbar
  button otherwise) — a long-press gesture is a follow-up.
- **Two-finger rotate.** Upstream has no orbit at all, and our modifier-orbit has
  no touch analogue; a twist gesture is possible but was not needed to make the
  game playable by touch.
- **Hover tooltips** (spec 47 §5) require a hover state touch does not have.
  They stay mouse-only rather than being retimed onto long-press.
- **On-screen keyboard.** The command palette's text field gets the native one;
  the pix engine still has no text widget of its own (specs 49 §8, 50 §6, 51 §5).
