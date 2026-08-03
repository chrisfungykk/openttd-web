/**
 * Menubar icons — inline SVG glyph map (Phase M, v0.39.0).
 *
 * Zero deps. Each entry is the inner markup of a 16×16 `viewBox="0 0 24 24"`
 * stroke icon using `currentColor`, so icons inherit the row's text colour and
 * hover/focus states for free. `iconSvg(id)` wraps the inner markup in an
 * `<svg>` shell; unknown ids return '' (fallback = no icon, per plan).
 */

// Inner path markup only — the wrapper is added by iconSvg().
const GLYPHS: Record<string, string> = {
  // ---- menu heads ----
  build: '<path d="M4 20h16M6 20v-6l6-4 6 4v6M9 20v-4h6v4"/>', // crane/warehouse
  windows: '<rect x="4" y="4" width="16" height="6" rx="1"/><rect x="4" y="14" width="16" height="6" rx="1"/>', // stack
  view: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', // eye
  game: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.5-2.4 1a7 7 0 0 0-1.7-1L14.5 3h-5l-.3 2.5a7 7 0 0 0-1.7 1l-2.4-1-2 3.5 2 1.5a7 7 0 0 0 0 2l-2 1.5 2 3.5 2.4-1a7 7 0 0 0 1.7 1L9.5 21h5l.3-2.5a7 7 0 0 0 1.7-1l2.4 1 2-3.5-2-1.5a7 7 0 0 0 .1-1z"/>', // gear

  // ---- Build items ----
  land: '<path d="M3 17l5-5 4 3 4-6 5 6"/><path d="M3 21h18"/>', // terrain
  rail: '<path d="M6 3v18M14 3v18M3 8h14M3 14h14M18 6l3 3-3 3"/>', // track
  road: '<path d="M4 21l3-18M20 21l-3-18M12 4v3M12 11v3M12 18v2"/>', // road w/ dashes
  water: '<path d="M3 8c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 14c2-2 4-2 6 0s4 2 6 0 4-2 6 0"/>', // waves
  air: '<path d="M12 2l3 8 7 3-7 2-3 7-3-7-7-2 7-3z"/>', // plane/spark
  editor: '<path d="M4 20h4L18 8l-4-4L4 16z"/><path d="M13 5l4 4"/>', // pencil

  // ---- Windows items ----
  news: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M7 9h7M7 13h10M7 16h6"/>',
  finances: '<path d="M12 2v20M17 6a5 3 0 0 0-5-2c-3 0-5 1.5-5 3.5S9 12 12 12s5 1 5 3.5-2 3.5-5 3.5a5 3 0 0 1-5-2"/>', // dollar
  graphs: '<path d="M4 4v16h16"/><path d="M7 15l4-5 3 3 4-6"/>',
  subsidies: '<path d="M12 2l2.5 5 5.5.8-4 4 1 5.5-5-2.7L7 18l1-5.5-4-4 5.5-.8z"/>', // star/reward
  company: '<path d="M4 21V8l8-5 8 5v13"/><path d="M9 21v-6h6v6"/>', // HQ building
  costats: '<rect x="4" y="12" width="4" height="8"/><rect x="10" y="7" width="4" height="13"/><rect x="16" y="4" width="4" height="16"/>', // bars
  infrastructure: '<path d="M3 20h18"/><path d="M6 20V10l6-4 6 4v10"/><path d="M10 20v-5h4v5"/>',
  depots: '<path d="M3 20V9l9-5 9 5v11"/><path d="M8 20v-6h8v6"/>',
  // pZ: group tree (WID_GL_LIST_GROUP) and autoreplace (WID_RV_*).
  groups: '<path d="M4 6h6M4 12h10M4 18h14"/><circle cx="19" cy="6" r="2"/>',
  autoreplace: '<path d="M4 8h11l-3-3M20 16H9l3 3"/>',
  fleet: '<rect x="3" y="9" width="18" height="7" rx="1"/><circle cx="7" cy="18" r="1.5"/><circle cx="17" cy="18" r="1.5"/><path d="M3 12h18"/>', // vehicle
  towns: '<path d="M3 21V10l5-3 5 3v11M13 21V13l4-2 4 2v8"/><path d="M6 21v-4h3v4"/>', // houses
  stations: '<rect x="4" y="7" width="16" height="8" rx="1"/><path d="M4 19h16M8 15v4M16 15v4"/>', // platform
  industries: '<path d="M4 21V11l5 3V11l5 3V6l6 4v11z"/><path d="M4 21h18"/>', // factory
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>', // gear (thin)
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.8.4-1 .9-1 1.7M12 17h.01"/>', // ?

  // ---- View items ----
  map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
  rotateCCW: '<path d="M4 4v6h6"/><path d="M4 10a8 8 0 1 1-1 6"/>',
  rotateCW: '<path d="M20 4v6h-6"/><path d="M20 10a8 8 0 1 0 1 6"/>',
  iso: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 12l9-5M12 12v10M12 12L3 7"/>', // cube
  perf: '<path d="M4 20V10M10 20V4M16 20v-8M22 20V8"/>', // meters

  // ---- Game items ----
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h7V3M8 21v-7h8v7"/>', // floppy
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', // hamburger

  // ---- R2 (spec 101): main icon-toolbar glyphs ----
  // Filled shapes read better at 16px than strokes for these six, so they set
  // their own fill; the shell's stroke is harmless on a filled path.
  pause: '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none"/>',
  fastforward: '<path d="M4 5l8 7-8 7z" fill="currentColor" stroke="none"/><path d="M13 5l8 7-8 7z" fill="currentColor" stroke="none"/>',
  zoomIn: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M11 8.5v5M8.5 11h5"/>',
  zoomOut: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M8.5 11h5"/>',
  tram: '<rect x="6" y="4" width="12" height="13" rx="2"/><path d="M6 10h12M12 2v2M9 21l1.5-4M15 21l-1.5-4"/>', // tramcar + pole
  music: '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
};

/** Wrap a glyph in a 16px svg shell. Unknown id → '' (no icon). */
export function iconSvg(id: string | undefined): string {
  if (!id) return '';
  const g = GLYPHS[id];
  if (!g) return '';
  return `<svg class="mb-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g}</svg>`;
}

/** Chevron used on menu heads; rotates via CSS when the menu is open. */
export function chevronSvg(): string {
  return `<svg class="mb-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
}
