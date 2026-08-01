/**
 * Sprite inspector window (P2, spec 62 §6).
 *
 * Lists every Action 1/5 block the loaded NewGRFs declare, with the sprite-id
 * range each claims and how many sprites it had truncated, plus a probe that
 * says where a given global id will actually be resolved from.
 */

import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import type { BlockRow, SpriteSource } from '../sprite_inspector';

const PROBE_DOWN = 1;
const PROBE_UP = 2;
const PROBE_JUMP = 3;
const ROW_BASE = 100;

const NAME_W = 190;
const GRF_W = 120;
const RANGE_W = 96;

export interface SpriteInspectHooks {
  blocks: () => BlockRow[];
  summary: () => string;
  /** Where the given global id resolves from. */
  resolve: (global: number) => SpriteSource;
}

export function openSpriteInspector(
  mgr: PixWindowManager, hooks: SpriteInspectHooks,
): PixWindow {
  // Start at the OpenTTD GUI base, the first id any Action 5 can claim.
  let probe = 4896;

  const build = () => {
    const blocks = hooks.blocks();
    const source = hooks.resolve(probe);

    const rows = blocks.map((b, i) => hbox([
      label(b.name, { minWidth: NAME_W, minHeight: 14 }),
      label(b.grfName, { minWidth: GRF_W, minHeight: 14 }),
      label(b.range, { minWidth: RANGE_W, minHeight: 14 }),
      textBtn(ROW_BASE + i, b.skipped > 0 ? `${b.count} (+${b.skipped} skipped)` : String(b.count),
        { minWidth: 116, minHeight: 14 }),
    ], { space: 2 }));

    const root = vbox([
      hbox([
        label('Block', { minWidth: NAME_W, minHeight: 14 }),
        label('NewGRF', { minWidth: GRF_W, minHeight: 14 }),
        label('Sprite ids', { minWidth: RANGE_W, minHeight: 14 }),
        label('Loaded', { minWidth: 116, minHeight: 14 }),
      ], { space: 2 }),
      ...(rows.length > 0
        ? rows
        : [label('No NewGRF sprite blocks', { minWidth: NAME_W, minHeight: 16 })]),
      label(hooks.summary(), { minWidth: NAME_W + GRF_W + RANGE_W, minHeight: 14 }),
      hbox([
        label('Probe id', { minWidth: 74, minHeight: 18 }),
        textBtn(PROBE_DOWN, '‹', { minWidth: 22, minHeight: 18 }),
        label(String(probe), { minWidth: 62, minHeight: 18 }),
        textBtn(PROBE_UP, '›', { minWidth: 22, minHeight: 18 }),
        textBtn(PROBE_JUMP, 'First override', { minWidth: 106, minHeight: 18 }),
      ], { space: 2 }),
      label(source.text, { minWidth: NAME_W + GRF_W + RANGE_W, minHeight: 16 }),
    ], { space: 2, pad: [3, 3, 3, 3] });

    return { root, blocks };
  };

  let current = build();
  const win = new PixWindow(current.root, { title: 'Sprite Inspector', persistKey: 'spriteinspect' });

  const apply = (): void => {
    current = build();
    win.applyContent(current.root);
    wire();
  };
  win.refresh = apply;

  function wire(): void {
    win.setTooltip(PROBE_DOWN, 'Previous sprite id');
    win.setTooltip(PROBE_UP, 'Next sprite id');
    win.setTooltip(PROBE_JUMP, 'Jump to the first id a NewGRF replaces');
    win.onClick(PROBE_DOWN, () => { probe = Math.max(0, probe - 1); apply(); });
    win.onClick(PROBE_UP, () => { probe += 1; apply(); });
    win.onClick(PROBE_JUMP, () => {
      const first = current.blocks.find((b) => b.kind === 'action5' && b.count > 0);
      if (!first) return;
      const start = parseInt(first.range.split('–')[0] ?? '', 10);
      if (Number.isFinite(start)) { probe = start; apply(); }
    });
    // Clicking a block row probes its first sprite.
    current.blocks.forEach((b: BlockRow, i: number) => {
      win.setTooltip(ROW_BASE + i,
        b.skipped > 0 ? `${b.skipped} sprite(s) declared past the end of this block` : b.name);
      win.onClick(ROW_BASE + i, () => {
        const start = parseInt(b.range.split('–')[0] ?? '', 10);
        if (Number.isFinite(start)) { probe = start; apply(); }
      });
    });
  }
  wire();

  mgr.add(win);
  return win;
}
