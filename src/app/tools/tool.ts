/**
 * Build tool-state machine. Toolbar buttons pick an active tool; pointer input
 * over the viewport drives a point/line/rect placement with a green/red ghost,
 * a running cost estimate (execute=false dry-run), and a commit on pointer-up
 * (one command per tile, or a single whole-rect command). Esc / right-click
 * cancels. Spec docs/spec/31-build-tools.md §3-4.
 */

import type { Simulation } from '../../sim';
import type { GameMap } from '../../sim/map';
import { tilesForDrag, type PlaceMethod, type Tile } from './place';
import { TOOL_ACTIONS, type Estimate, type ToolAction, type ToolOpts } from './actions';
import type { BuildGhost } from './ghost';
import { measurementText, styleForDrag } from '../../ui/highlight';

export interface ToolHost {
  sim: Simulation;
  map: GameMap;
  ghost: BuildGhost;
  /** Update the floating cost readout (null = clear). */
  onCost: (text: string | null) => void;
  /**
   * Surface a build error to the user.
   *
   * R7 (spec 106 §5): `tile` is the tile the failed command addressed, so the
   * error window can offer to show it. Optional — an error with no tile (a
   * money or ownership refusal, say) has nothing to point at.
   */
  onError: (message: string, tile?: number) => void;
  /** Notify the renderer which tiles changed so they can be rebuilt. */
  afterCommit: (tiles: Tile[]) => void;
  /** V2: committed build cost at its anchor tile (for the floating cost text). */
  onCommitCost?: (cost: number, anchor: Tile) => void;
  /** Reflect the active-tool change (e.g. toolbar button state). */
  onToolChanged?: (kind: string | null) => void;
  /**
   * U3 (spec 49 §3): the tiles a drag currently covers, reported on every
   * preview. The bridge list uses it to size its candidates against the span
   * actually being built (upstream opens that window *after* the drag).
   */
  onPreview?: (kind: string, tiles: Tile[]) => void;
  /**
   * J3 (spec 90 §5): upstream's drag measurement — length or area, plus the
   * height difference across the drag — or null when there is nothing to show
   * (a one-tile drag, or no drag in progress). Called on every preview and
   * cleared on commit/cancel, mirroring `ShowMeasurementTooltips` /
   * `HideMeasurementTooltips` (viewport.cpp:2786-2796).
   */
  onMeasure?: (text: string | null) => void;
}

interface ActiveTool {
  kind: string;
  action: ToolAction;
  opts: ToolOpts;
  method: PlaceMethod;
}

export class ToolController {
  private active: ActiveTool | null = null;
  private dragStart: Tile | null = null;

  constructor(private host: ToolHost) {}

  get activeKind(): string | null {
    return this.active?.kind ?? null;
  }

  setTool(kind: string, opts: ToolOpts = {}): void {
    // Toggle off if the same tool is picked again (a toolbar button press).
    if (this.active?.kind === kind && sameOpts(this.active.opts, opts)) {
      this.clearTool();
      return;
    }
    this.armTool(kind, opts);
  }

  /**
   * U3: select a tool *without* the toggle-off behaviour. The picker windows
   * re-apply their selection on every click, including clicks that change
   * something which is not a tool opt (the coverage highlight, the drag-size
   * mode); routing those through `setTool` deselected the tool instead, because
   * the kind and opts had not changed.
   */
  armTool(kind: string, opts: ToolOpts = {}): void {
    const action = TOOL_ACTIONS[kind];
    if (!action) {
      console.warn(`[tools] no action registered for "${kind}"`);
      return;
    }
    if (this.active?.kind === kind && sameOpts(this.active.opts, opts)) return;
    this.active = { kind, action, opts, method: action.method };
    this.dragStart = null;
    this.host.ghost.hide();
    this.host.onCost(null);
    this.host.onMeasure?.(null);
    this.host.onToolChanged?.(kind);
  }

  clearTool(): void {
    this.active = null;
    this.dragStart = null;
    this.host.ghost.hide();
    this.host.onCost(null);
    this.host.onMeasure?.(null);
    this.host.onToolChanged?.(null);
  }

  onPointerDown(tile: Tile): void {
    if (!this.active) return;
    this.dragStart = tile;
    this.preview(tile);
  }

  onPointerMove(tile: Tile): void {
    if (!this.active || !this.dragStart) return;
    this.preview(tile);
  }

  onPointerUp(tile: Tile): void {
    if (!this.active || !this.dragStart) return;
    const start = this.dragStart;
    this.dragStart = null;
    this.commit(start, tile);
  }

  /** Esc / right-click: abort a drag or deselect the tool. */
  cancel(): void {
    if (this.dragStart) {
      this.dragStart = null;
      this.host.ghost.hide();
      this.host.onCost(null);
      this.host.onMeasure?.(null);
    } else {
      this.clearTool();
    }
  }

  /**
   * J3 (spec 90 §4): whether the hovered tile is a valid target for the active
   * tool — upstream's `SetSelectionRed` (viewport.cpp:2256-2260), which each
   * place-callback sets from its own dry-run so the square turns red *before*
   * you commit. Null means "no tool, or no opinion": nothing to tint.
   *
   * This runs off the same `execute=false` estimate the drag preview uses, so
   * hover and drag can't disagree about what is buildable. A tool with only a
   * whole-rect estimator has no single-tile answer, and says so rather than
   * inventing one from a 1x1 rectangle, which is a different query.
   */
  hoverValid(tile: Tile): boolean | null {
    const a = this.active;
    if (!a || this.dragStart) return null;
    if (!a.action.estimate) return null;
    return a.action.estimate(this.host.sim.state, this.host.map.tileXY(tile.x, tile.y), a.opts).ok;
  }

  private coveredTiles(start: Tile, cur: Tile): Tile[] {
    return tilesForDrag(this.active!.method, start.x, start.y, cur.x, cur.y);
  }

  private estimate(start: Tile, cur: Tile): Estimate {
    const a = this.active!;
    const s = this.host.sim.state;
    if (a.action.rectEstimate) {
      return a.action.rectEstimate(s, start.x, start.y, cur.x, cur.y, a.opts);
    }
    if (a.action.estimate) {
      let cost = 0;
      let ok = true;
      let error: string | undefined;
      for (const t of this.coveredTiles(start, cur)) {
        const e = a.action.estimate(s, this.host.map.tileXY(t.x, t.y), a.opts);
        cost += e.cost;
        if (!e.ok) {
          ok = false;
          error = error ?? e.error;
        }
      }
      return error === undefined ? { ok, cost } : { ok, cost, error };
    }
    return { ok: true, cost: 0 };
  }

  private preview(cur: Tile): void {
    const start = this.dragStart!;
    const tiles = this.coveredTiles(start, cur);
    const est = this.estimate(start, cur);
    this.host.onPreview?.(this.active!.kind, tiles);
    this.host.ghost.show(tiles, est.ok);
    this.host.onCost(est.ok ? formatCost(est.cost) : (est.error ?? 'Invalid location'));
    this.host.onMeasure?.(this.measure(start, cur));
  }

  /**
   * J3: the drag measurement for the current span. The height lookup is
   * clamped to the map, because `calcHeightdiff` reads *corner* tiles one past
   * the drag's own end (viewport.cpp:2968-2977 adds a direction offset before
   * sampling) and a drag against the map edge would otherwise read off-map.
   */
  private measure(start: Tile, cur: Tile): string | null {
    const m = this.host.map;
    const heightAt = (x: number, y: number): number =>
      m.height[m.tileXY(
        Math.min(Math.max(x, 0), m.sizeX - 1),
        Math.min(Math.max(y, 0), m.sizeY - 1),
      )]!;
    return measurementText(styleForDrag(this.active!.method, start, cur), start, cur, heightAt);
  }

  private commit(start: Tile, cur: Tile): void {
    const a = this.active!;
    const est = this.estimate(start, cur);
    this.host.ghost.hide();
    this.host.onCost(null);
    this.host.onMeasure?.(null);
    if (!est.ok) {
      // R7 (spec 106 §5): name the tile the build was refused at, so the error
      // can offer to show it. `cur` is where the pointer released — the end of
      // a drag, and the tile a player is thinking about.
      this.host.onError(est.error ?? 'Cannot build here', this.host.map.tileXY(cur.x, cur.y));
      return;
    }
    const sim = this.host.sim;
    const tiles = this.coveredTiles(start, cur);
    if (a.action.rectCommand) {
      const c = a.action.rectCommand(start.x, start.y, cur.x, cur.y, a.opts, (x, y) =>
        this.host.map.tileXY(x, y),
      );
      sim.commands.submit({ tick: sim.state.tick, type: c.type, payload: c.payload });
    } else if (a.action.command) {
      for (const t of tiles) {
        const c = a.action.command(this.host.map.tileXY(t.x, t.y), a.opts);
        sim.commands.submit({ tick: sim.state.tick, type: c.type, payload: c.payload });
      }
    }
    this.host.afterCommit(tiles);
    if (est.cost !== 0) this.host.onCommitCost?.(est.cost, cur);
  }
}

function sameOpts(a: ToolOpts, b: ToolOpts): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => a[k] === b[k]);
}

function formatCost(cost: number): string {
  if (cost === 0) return '—';
  const sign = cost < 0 ? '+' : ''; // negative cost = income (refund)
  return `${sign}$${Math.abs(cost).toLocaleString('en-US')}`;
}
