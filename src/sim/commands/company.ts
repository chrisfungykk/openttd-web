/**
 * Company lifecycle commands (S4, spec 58) — `CmdBuyCompany`
 * (economy.cpp:2013-2060), `CmdSetCompanyManagerFace` (company_cmd.cpp:1057),
 * `CmdSetCompanyColour` (:1094), `CmdRenameCompany` (:1193) and `CmdGiveMoney`
 * (:1316). K4 adds `CmdSetCompanyMaxLoan` (misc_cmd.cpp:125-143) and the
 * engine-preview accept/decline commands (`CmdWantEnginePreview`,
 * engine.cpp:1039-1047; decline is a non-upstream convenience, see
 * `EnginePreviewManager.decline`).
 *
 * All of them no-op unless `state.companiesEnabled`, so the corpus is untouched
 * and a replay that predates S4 behaves identically.
 */

import { registerCommand } from '../command';
import {
  buyCompany, checkTakeoverVehicleLimit, setCompanyColour, renameCompany, renamePresident,
  giveMoney, isValidFace, transferTownRatings, RemoveReason, setCompanyMaxLoan, type Company,
  changeCompanySetting,
} from '../companies';
import { faceVarsFor } from '../data/company_faces';
import type { GameState } from '../state';

/**
 * `DoAcquireCompany` + `ChangeOwnershipOfCompanyItems` (economy.cpp:1986-2011,
 * :316-...), restricted to the state we actually own per-company: money, the
 * town ratings and exclusive rights, and the company record itself.
 *
 * Per-object ownership (stations, vehicles, groups) is a single-company model
 * today — the world belongs to company 0 — so a buyout transfers the *balance
 * sheet* and dissolves the target. Spec 58 §9 records the deferral.
 */
export function acquireCompany(state: GameState, buyer: Company, target: Company): void {
  for (const town of state.townManager.towns.values()) {
    transferTownRatings(town, target.id, buyer.id);
  }
  buyer.money += target.money;
  buyer.loan += target.loan;
  state.companies.remove(target.id);
  if (buyer.id === 0) { state.money = buyer.money; state.loan = buyer.loan; }
}

/** Dissolve a company outright (`CCA_DELETE`, reason `CRR_BANKRUPT`). */
export function dissolveCompany(state: GameState, c: Company, _reason = RemoveReason.Bankrupt): void {
  for (const town of state.townManager.towns.values()) {
    transferTownRatings(town, c.id, null);
  }
  state.companies.remove(c.id);
}

export function registerCompanyCommands(): void {
  // buy_company {target, hostile: 0|1}
  registerCommand('buy_company', (state, cmd) => {
    if (!state.companiesEnabled) return;
    const buyer = state.localCompany;
    if (!buyer) return;
    const target = state.companies.get(Number(cmd.payload['target']));
    const hostile = Number(cmd.payload['hostile'] ?? 0) === 1;

    const limits = {
      trains: 5000, road: 5000, ships: 5000, aircraft: 200, // vehicle.h defaults
    };
    const limitOk = target === null ? false : checkTakeoverVehicleLimit(
      state.companyAssets(buyer.id).vehicleCounts,
      state.companyAssets(target.id).vehicleCounts,
      limits,
    );

    const r = buyCompany(
      buyer, target, hostile,
      { hostile: target ? state.hostileTakeoverValueFor(target) : 0 },
      limitOk,
    );
    if (!r.ok || !target) return;
    buyer.money -= r.cost;
    acquireCompany(state, buyer, target);
  });

  // set_company_face {style, bits}
  registerCommand('set_company_face', (state, cmd) => {
    if (!state.companiesEnabled) return;
    const c = state.localCompany;
    if (!c) return;
    const style = Number(cmd.payload['style']) | 0;
    const bits = Number(cmd.payload['bits']) >>> 0;
    if (!isValidFace(bits, faceVarsFor(style))) return;
    c.face = { style, bits };
  });

  // set_company_colour {scheme, primary: 0|1, colour}
  registerCommand('set_company_colour', (state, cmd) => {
    if (!state.companiesEnabled) return;
    const c = state.localCompany;
    if (!c) return;
    setCompanyColour(
      c,
      Number(cmd.payload['scheme']) | 0,
      Number(cmd.payload['primary'] ?? 1) === 1,
      Number(cmd.payload['colour']) | 0,
      state.companies.all(),
    );
  });

  /**
   * R5 (spec 103 §3): `CmdChangeCompanySetting` (settings.cpp:1796). Writes one
   * of the nine `CompanySettings` fields on the *acting* company — which is the
   * point of the command, since the same nine were previously global.
   *
   * An unknown name is silently dropped rather than throwing: upstream returns
   * `CMD_ERROR`, and a command that returns an error is a no-op in a stream
   * that has nowhere to report it.
   */
  registerCommand('change_company_setting', (state, cmd) => {
    if (!state.companiesEnabled) return;
    const c = state.localCompany;
    if (!c) return;
    changeCompanySetting(c.settings, String(cmd.payload['name'] ?? ''), Number(cmd.payload['value'] ?? 0));
  });

  // rename_company {name}
  registerCommand('rename_company', (state, cmd) => {
    if (!state.companiesEnabled) return;
    const c = state.localCompany;
    if (!c) return;
    renameCompany(c, String(cmd.payload['name'] ?? ''), state.companies.all());
  });

  // rename_president {name}
  registerCommand('rename_president', (state, cmd) => {
    if (!state.companiesEnabled) return;
    const c = state.localCompany;
    if (!c) return;
    renamePresident(c, String(cmd.payload['name'] ?? ''), state.companies.all());
  });

  // give_money {dest, amount}
  registerCommand('give_money', (state, cmd) => {
    if (!state.companiesEnabled) return;
    const from = state.localCompany;
    if (!from) return;
    const to = state.companies.get(Number(cmd.payload['dest']));
    const r = giveMoney(from, to, Number(cmd.payload['amount']) | 0);
    if (r.ok && from.id === 0) state.money = from.money;
  });

  // K4: set_company_max_loan {company, amount}. Upstream is Game-Script-only
  // (`_current_company != OWNER_DEITY` rejected, misc_cmd.cpp:129); this port
  // has no separate deity actor, so any caller may target any company id — the
  // same "no per-command ownership gate" precedent as commands/gs.ts.
  registerCommand('set_company_max_loan', (state, cmd) => {
    if (!state.companiesEnabled) return;
    const target = state.companies.get(Number(cmd.payload['company']));
    const r = setCompanyMaxLoan(target, Number(cmd.payload['amount']) | 0, state.maxLoan);
    if (r.ok && target && target.id === 0) state.maxLoan = target.maxLoan;
  });

  // K4: want_engine_preview {kind, id}. `CmdWantEnginePreview` (engine.cpp:1039-1047):
  // only the company currently holding the exclusive offer may accept it.
  registerCommand('want_engine_preview', (state, cmd) => {
    if (!state.companiesEnabled || !state.enginePreviewManager) return;
    const c = state.localCompany;
    if (!c) return;
    const engineKey = `${String(cmd.payload['kind'] ?? 'rail')}:${Number(cmd.payload['id']) | 0}`;
    state.enginePreviewManager.accept(engineKey, c.id);
  });

  // K4: decline_engine_preview {kind, id}. Non-upstream — see
  // `EnginePreviewManager.decline`'s doc comment for why there is no real
  // `CmdDecline*` to port and what this stands in for.
  registerCommand('decline_engine_preview', (state, cmd) => {
    if (!state.companiesEnabled || !state.enginePreviewManager) return;
    const c = state.localCompany;
    if (!c) return;
    const engineKey = `${String(cmd.payload['kind'] ?? 'rail')}:${Number(cmd.payload['id']) | 0}`;
    state.enginePreviewManager.decline(engineKey, c.id);
  });
}
