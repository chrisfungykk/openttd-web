/**
 * NewGRF manager window model (P1, spec 61 §5) — pure.
 *
 * `NewGRFWindow` (newgrf_gui.cpp): the ordered list with its status column, and
 * the parameter pane for the selected GRF. Text and enable/disable only; the
 * pix window renders what these return.
 */

import {
  GrfStatus, grfDisplayName, declaredParams, readParam,
  type GrfConfig, type GrfConfigList,
} from '../sim/newgrf_manager';
import { GrfParamType, paramValueLabel, type GrfParamInfo } from '../sim/newgrf_act14';

/** One row of the GRF list. */
export interface GrfRow {
  index: number;
  name: string;
  grfId: string;
  status: GrfStatus;
  /** "Active" / "Disabled" / … — the status column. */
  statusText: string;
  /** How many parameters this GRF declares. */
  paramCount: number;
}

export function statusText(s: GrfStatus): string {
  switch (s) {
    case GrfStatus.Disabled: return 'Disabled';
    case GrfStatus.NotFound: return 'Not found';
    case GrfStatus.Initialised: return 'Loaded';
    case GrfStatus.Activated: return 'Active';
    default: return 'Unknown';
  }
}

export function grfRows(list: GrfConfigList): GrfRow[] {
  return list.items.map((c, index) => ({
    index,
    name: grfDisplayName(c),
    grfId: c.grfId,
    status: c.status,
    statusText: statusText(c.status),
    paramCount: declaredParams(c).length,
  }));
}

/** One row of the parameter pane. */
export interface ParamRow {
  /** Index into `declaredParams(config)`. */
  index: number;
  name: string;
  desc: string;
  /** True for a checkbox, false for a stepper. */
  isBool: boolean;
  value: number;
  /** The value as shown: a `VALU` label where one exists, else the number. */
  valueText: string;
  min: number;
  max: number;
  /** False when the value is already at that end of the range. */
  canDecrease: boolean;
  canIncrease: boolean;
}

export function paramRows(config: GrfConfig): ParamRow[] {
  return declaredParams(config).map((p: GrfParamInfo, index: number) => {
    const value = readParam(config, p);
    const isBool = p.type === GrfParamType.Bool;
    // A bool is 0/1 whatever LIMI says, since its type fixes the range.
    const min = isBool ? 0 : p.minValue;
    const max = isBool ? 1 : p.maxValue;
    return {
      index,
      name: p.name !== '' ? p.name : `Parameter ${p.index}`,
      desc: p.desc,
      isBool,
      value,
      valueText: isBool ? (value !== 0 ? 'On' : 'Off') : paramValueLabel(p, value),
      min,
      max,
      canDecrease: value > min,
      canIncrease: value < max,
    };
  });
}

/** The next value for a stepper click, clamped — a bool just toggles. */
export function stepParam(row: ParamRow, delta: number): number {
  if (row.isBool) return row.value !== 0 ? 0 : 1;
  return Math.min(Math.max(row.value + delta, row.min), row.max);
}

/** Whether the list buttons apply to the current selection. */
export interface GrfButtons {
  moveUp: boolean;
  moveDown: boolean;
  remove: boolean;
  hasParams: boolean;
}

export function grfButtons(list: GrfConfigList, selected: number | null): GrfButtons {
  const n = list.items.length;
  const has = selected !== null && selected >= 0 && selected < n;
  return {
    moveUp: has && selected > 0,
    moveDown: has && selected < n - 1,
    remove: has,
    hasParams: has && declaredParams(list.items[selected]!).length > 0,
  };
}

/** The summary line under the list. */
export function grfSummary(list: GrfConfigList): string {
  const n = list.items.length;
  if (n === 0) return 'No NewGRFs loaded';
  const disabled = list.items.filter((c) => c.status === GrfStatus.Disabled).length;
  const suffix = disabled > 0 ? `, ${disabled} disabled` : '';
  return `${n} NewGRF${n === 1 ? '' : 's'} loaded${suffix} — later entries override earlier ones`;
}

export { GrfStatus };
export type { GrfConfig, GrfConfigList };
