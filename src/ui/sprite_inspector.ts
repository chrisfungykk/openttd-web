/**
 * Sprite inspector model (P2, spec 62 §6) — pure.
 *
 * Lists what each loaded NewGRF claims through its Action 1/5 blocks, and
 * resolves a global sprite id to whichever source actually serves it — so a GRF
 * that *should* have replaced something can be checked against what the
 * renderer will really draw.
 */

import { scanSpriteBlocks, type SpriteBlock, type SpriteScan, type ScanRecord } from '../sim/newgrf_act5';

/** One row of the block list. */
export interface BlockRow {
  /** Which GRF in the config list this block came from. */
  grf: number;
  grfName: string;
  kind: 'action5' | 'action1';
  name: string;
  /** "5088–5095" for a replacement block, "—" for an Action 1 set. */
  range: string;
  count: number;
  skipped: number;
}

function rangeText(b: SpriteBlock): string {
  if (b.firstSprite < 0) return '—';
  if (b.count === 0) return '—';
  return b.count === 1
    ? String(b.firstSprite)
    : `${b.firstSprite}–${b.firstSprite + b.count - 1}`;
}

/** Scan every GRF once, in list order. */
export function scanAll(
  grfs: readonly { name: string; records: readonly ScanRecord[] }[],
): { name: string; scan: SpriteScan }[] {
  return grfs.map((g) => ({ name: g.name, scan: scanSpriteBlocks(g.records) }));
}

export function blockRows(
  scans: readonly { name: string; scan: SpriteScan }[],
): BlockRow[] {
  const out: BlockRow[] = [];
  scans.forEach((s, grf) => {
    for (const b of s.scan.blocks) {
      out.push({
        grf, grfName: s.name, kind: b.kind, name: b.name,
        range: rangeText(b), count: b.count, skipped: b.skipped,
      });
    }
  });
  return out;
}

/** Where a global sprite id is resolved from. */
export interface SpriteSource {
  global: number;
  /** 'base' = OpenGFX, 'grf' = a NewGRF override, 'none' = nothing has it. */
  from: 'base' | 'grf' | 'none';
  /** The overriding GRF's name, when `from === 'grf'`. */
  grfName?: string;
  /** The block that claimed it. */
  block?: string;
  text: string;
}

/**
 * Resolve one id. `hasBase` is the renderer's own "does the base set have
 * this?" — the inspector reports what will be drawn, not what ought to be.
 */
export function resolveSprite(
  global: number,
  overrides: ReadonlyMap<number, { grf: number; index: number; block: string }>,
  grfNames: readonly string[],
  hasBase: boolean,
): SpriteSource {
  const o = overrides.get(global);
  if (o) {
    const grfName = grfNames[o.grf] ?? `GRF ${o.grf}`;
    return {
      global, from: 'grf', grfName, block: o.block,
      text: `${global}: from ${grfName} (${o.block}, sprite #${o.index})`,
    };
  }
  if (hasBase) return { global, from: 'base', text: `${global}: base set` };
  return { global, from: 'none', text: `${global}: not present` };
}

/** The summary line. */
export function inspectorSummary(
  scans: readonly { name: string; scan: SpriteScan }[],
  overrideCount: number,
): string {
  if (scans.length === 0) return 'No NewGRFs loaded';
  const blocks = scans.reduce((n, s) => n + s.scan.blocks.length, 0);
  const skipped = scans.reduce(
    (n, s) => n + s.scan.blocks.reduce((m, b) => m + b.skipped, 0), 0);
  const tail = skipped > 0 ? `, ${skipped} sprite${skipped === 1 ? '' : 's'} skipped` : '';
  return `${blocks} block${blocks === 1 ? '' : 's'}, ${overrideCount} sprite${overrideCount === 1 ? '' : 's'} overridden${tail}`;
}

export type { SpriteBlock, SpriteScan, ScanRecord };
