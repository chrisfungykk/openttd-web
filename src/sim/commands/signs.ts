/**
 * Sign + land-purchase commands (B6). place/rename/remove signs; buy/sell owned
 * land. New command types → inert in the determinism replay corpus.
 */

import { registerCommand } from '../command';

const LAND_PRICE_BASE = 200; // PR_PURCHASE_LAND (approx)

export function registerSignCommands(): void {
  registerCommand('place_sign', (state, cmd) => {
    state.signs.place(Number(cmd.payload['tile']), String(cmd.payload['text'] ?? 'Sign'));
  });

  registerCommand('rename_sign', (state, cmd) => {
    state.signs.rename(Number(cmd.payload['id']), String(cmd.payload['text'] ?? ''));
  });

  registerCommand('remove_sign', (state, cmd) => {
    state.signs.remove(Number(cmd.payload['id']));
  });

  registerCommand('buy_land', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    if (state.land.purchase(tile, 1)) {
      state.money -= state.prices.computeBase(LAND_PRICE_BASE);
    }
  });

  registerCommand('sell_land', (state, cmd) => {
    const tile = Number(cmd.payload['tile']);
    if (state.land.sell(tile, 1)) {
      state.money += Math.floor(state.prices.computeBase(LAND_PRICE_BASE) / 2);
    }
  });

  // W4: build/relocate the company HQ (CmdBuildCompanyHQ, object_cmd.cpp).
  registerCommand('build_hq', (state, cmd) => {
    state.hqTile = Number(cmd.payload['tile']);
    state.money -= state.prices.computeBase(700); // PR_BUILD_STATION_RAIL×… (approx)
  });
}
