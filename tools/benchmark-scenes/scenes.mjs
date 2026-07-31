/**
 * V5 (spec 46 §9): the benchmark scenes the screenshot QA harness renders.
 *
 * Scenes are *generator descriptors*, not binary saves: a seed + worldgen params
 * + an optional in-page setup script. That keeps them valid across save-format
 * bumps (V4 alone moved us to save v8) and costs nothing in the repo. The app's
 * `?autostart=1` URL params (src/app/main.ts) boot one directly, skipping the
 * landing screen.
 *
 * `setup` runs in the page after the world is up, via Runtime.evaluate. It has
 * `window.sim`, `window.cam`, `window.retro`, `window.transparency`,
 * `window.__toolTest` / `__dragTest` and the `__open*` window hooks available.
 */

/** Frame the camera on the first town, so a scene isn't a random patch of sea. */
const FOCUS_FIRST_TOWN = `(() => {
  const s = window.sim.state, m = s.map;
  const t = [...(s.townManager?.towns?.values?.() ?? [])][0];
  if (t) window.cam.centerOn(m.tileX(t.xy), m.tileY(t.xy), 45);
  else window.cam.centerOn(m.sizeX / 2, m.sizeY / 2, 60);
})()`;

export const SCENES = [
  {
    name: '01-temperate-town-retro',
    what: 'Retro tier, temperate town cluster — the default presentation baseline.',
    params: { seed: 1, size: 256, landscape: 'temperate', tier: 'retro' },
    setup: FOCUS_FIRST_TOWN,
  },
  {
    name: '02-temperate-town-modern',
    what: 'Same world/framing on the 3D tier — the tier-to-tier comparison shot.',
    params: { seed: 1, size: 256, landscape: 'temperate', tier: 'modern' },
    setup: FOCUS_FIRST_TOWN,
  },
  {
    name: '03-rail-junction-retro',
    what: 'Built rail line + depots (buildDemoLine) — infrastructure sprite coverage.',
    params: { seed: 1, size: 256, landscape: 'temperate', tier: 'retro' },
    setup: `(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '5' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '6' }));
    })()`,
    /** Give the queued commands a few sim ticks + a rebuild before shooting. */
    settleMs: 6000,
  },
  {
    name: '04-arctic-snowline-retro',
    what: 'Arctic: the snow line and its four ground densities (V4 climate).',
    params: { seed: 7, size: 256, landscape: 'arctic', tier: 'retro' },
    setup: FOCUS_FIRST_TOWN,
  },
  {
    name: '05-tropic-desert-retro',
    what: 'Tropic: desert + rainforest zones, the climate GRF overlay in action.',
    params: { seed: 7, size: 256, landscape: 'tropic', tier: 'retro' },
    setup: FOCUS_FIRST_TOWN,
  },
  {
    name: '06-toyland-retro',
    what: 'Toyland: the widest climate-overlay sprite replacement (66 ranges).',
    params: { seed: 7, size: 256, landscape: 'toyland', tier: 'retro' },
    setup: FOCUS_FIRST_TOWN,
  },
  {
    name: '07-transparency-all-on-retro',
    what: 'V5: every non-locked transparency option set (the X key state).',
    params: { seed: 1, size: 256, landscape: 'temperate', tier: 'retro' },
    setup: `${FOCUS_FIRST_TOWN}; window.transparency.resetRestoreAll();`,
  },
  {
    name: '08-transparency-invisible-retro',
    what: 'V5: trees + houses invisible — the ground must survive (spec 46 §4).',
    params: { seed: 1, size: 256, landscape: 'temperate', tier: 'retro' },
    setup: `${FOCUS_FIRST_TOWN};
      window.transparency.toggleInvisibilityWithTransparency(1); // TO_TREES
      window.transparency.toggleInvisibilityWithTransparency(2); // TO_HOUSES`,
  },
];

/** Build the app URL for one scene. */
export function sceneUrl(base, scene) {
  const q = new URLSearchParams({ autostart: '1', ...Object.fromEntries(
    Object.entries(scene.params).map(([k, v]) => [k, String(v)]),
  ) });
  return `${base}?${q.toString()}`;
}
