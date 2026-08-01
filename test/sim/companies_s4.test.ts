/**
 * S4 (spec 58) — company lifecycle: the two valuations, the monthly bankruptcy
 * clock, the takeover-offer rotation, `CmdBuyCompany`'s rules, and the
 * face/livery/rename/give-money commands.
 *
 * Expected values are derived from the upstream formulas cited in the spec, not
 * from our implementation.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import {
  Company, CompanyManager, MAX_COMPANIES, Colours, COLOUR_END, INVALID_COLOUR,
  LiveryScheme, LS_END, assetValue, companyValueOf, hostileTakeoverValue,
  checkBankrupt, stepTakeover, takeOverTimeout, checkTakeoverVehicleLimit,
  buyCompany, setCompanyColour, renameCompany, giveMoney, MAX_GIVE_MONEY,
  updateCompanyLiveries, maskHas, maskSet, MASK_ALL,
  faceBits, setFaceBits, changeFaceBits, isValidFace, activeFaceVars, scaleFaceBits,
  transferTownRatings,
} from '../../src/sim/companies';
import { FACE_STYLES, faceVarsFor } from '../../src/sim/data/company_faces';
import { RATING_INITIAL } from '../../src/sim/town_authority';
import { DAY_TICKS } from '../../src/sim/tick';

function co(id: number, money: number, loan = 0): Company {
  const c = new Company(id);
  c.money = money;
  c.loan = loan;
  return c;
}

const NO_ASSETS = { stationFacilities: 0, vehicleValues: [], vehicleCounts: { trains: 0, road: 0, ships: 0, aircraft: 0 } };

describe('S4 valuations (economy.cpp:115-192)', () => {
  it('asset value counts station facilities × price × 25', () => {
    expect(assetValue({ ...NO_ASSETS, stationFacilities: 3 }, 100)).toBe(3 * 100 * 25);
  });

  it('a vehicle contributes value * 3 >> 1, i.e. floor(1.5 × value)', () => {
    // 999 * 3 = 2997, >> 1 = 1498 — not 1498.5 and not 1499.
    expect(assetValue({ ...NO_ASSETS, vehicleValues: [999] }, 0)).toBe(1498);
    expect(assetValue({ ...NO_ASSETS, vehicleValues: [1000] }, 0)).toBe(1500);
  });

  it('company value adds money and subtracts the loan', () => {
    expect(companyValueOf(50000, 10000, 30000)).toBe(30000);
  });

  it('the bankruptcy path ignores the loan (includingLoan = false)', () => {
    expect(companyValueOf(50000, 10000, 30000, false)).toBe(60000);
  });

  it('company value is floored at 1, never zero or negative', () => {
    expect(companyValueOf(0, -999999, 0)).toBe(1);
  });

  it('hostile takeover adds the loan back and two years of profit', () => {
    const quarters = [
      { income: 1000, expenses: -400 }, // net 600
      { income: 500, expenses: -900 },  // net -400 → clamped to 0
      { income: 200, expenses: 0 },     // net 200
      { income: 0, expenses: 0 },
    ];
    // 50000 assets + 30000 loan + (600 + 0 + 200) * 2
    expect(hostileTakeoverValue(50000, 10000, 30000, quarters)).toBe(50000 + 30000 + 1600);
  });

  it('a negative balance counts as extra loan', () => {
    expect(hostileTakeoverValue(1000, -500, 0, [])).toBe(1500);
  });

  it('takeover value ignores positive money — the seller walks off with it', () => {
    expect(hostileTakeoverValue(1000, 9999, 0, [])).toBe(1000);
  });
});

describe('S4 bankruptcy clock (economy.cpp:545-635)', () => {
  const value = () => 12345;

  it('is solvent while net debt is within one further loan', () => {
    // money 0, loan 100000, maxLoan 300000 → 0 - 100000 >= -300000 → solvent.
    const c = co(0, 0, 100000);
    expect(checkBankrupt(c, value).kind).toBe('none');
    expect(c.monthsOfBankruptcy).toBe(0);
  });

  it('starts counting once past that threshold', () => {
    const c = co(0, -250000, 100000); // -350000 < -300000
    expect(checkBankrupt(c, value).kind).toBe('none');
    expect(c.monthsOfBankruptcy).toBe(1);
  });

  it('warns on the 4th consecutive month, offers on the 7th, dissolves on the 10th', () => {
    const c = co(0, -999999, 100000);
    const kinds: string[] = [];
    for (let m = 0; m < 10; m++) kinds.push(checkBankrupt(c, value).kind);
    expect(kinds).toEqual([
      'none', 'none', 'none', 'warned', 'none', 'none', 'forSale', 'none', 'none', 'dissolve',
    ]);
  });

  it('freezes the offer price and excludes the owner from the ask mask', () => {
    const c = co(3, -999999, 100000);
    for (let m = 0; m < 6; m++) checkBankrupt(c, value);
    const ev = checkBankrupt(c, value);
    expect(ev).toEqual({ kind: 'forSale', value: 12345 });
    expect(c.bankruptValue).toBe(12345);
    expect(maskHas(c.bankruptAsked, 3)).toBe(true); // don't ask the owner
    expect(maskHas(c.bankruptAsked, 0)).toBe(false);
  });

  it('recovering clears the counter and the ask mask', () => {
    const c = co(0, -999999, 100000);
    for (let m = 0; m < 7; m++) checkBankrupt(c, value);
    expect(c.bankruptAsked).not.toBe(0);
    c.money = 0;
    expect(checkBankrupt(c, value)).toEqual({ kind: 'recovered' });
    expect(c.monthsOfBankruptcy).toBe(0);
    expect(c.bankruptAsked).toBe(0);
  });

  it('reports "none" rather than "recovered" for a company that was never in trouble', () => {
    expect(checkBankrupt(co(0, 500000, 0), value)).toEqual({ kind: 'none' });
  });
});

describe('S4 takeover offer rotation (company_cmd.cpp:707-766)', () => {
  const timeout = takeOverTimeout(DAY_TICKS);

  it('the timeout is a quarter of ticks spread over the other companies', () => {
    expect(timeout).toBe(Math.trunc((3 * 30 * DAY_TICKS) / (MAX_COMPANIES - 1)));
  });

  it('asks the best performer first', () => {
    const c = co(0, -1);
    c.bankruptAsked = maskSet(0, 0);
    const cands = [
      { id: 1, performance: 100, withinVehicleLimit: true, goingBankrupt: false },
      { id: 2, performance: 900, withinVehicleLimit: true, goingBankrupt: false },
      { id: 3, performance: 400, withinVehicleLimit: true, goingBankrupt: false },
    ];
    expect(stepTakeover(c, cands, timeout)).toEqual({ kind: 'asked', id: 2 });
    expect(c.bankruptTimeout).toBe(timeout);
  });

  it('never asks a company that is itself going bankrupt', () => {
    const c = co(0, -1);
    c.bankruptAsked = maskSet(0, 0);
    const cands = [
      { id: 1, performance: 900, withinVehicleLimit: true, goingBankrupt: true },
      { id: 2, performance: 100, withinVehicleLimit: true, goingBankrupt: false },
    ];
    expect(stepTakeover(c, cands, timeout)).toEqual({ kind: 'asked', id: 2 });
  });

  it('skips a buyer that would exceed a vehicle limit', () => {
    const c = co(0, -1);
    c.bankruptAsked = maskSet(0, 0);
    const cands = [
      { id: 1, performance: 900, withinVehicleLimit: false, goingBankrupt: false },
      { id: 2, performance: 100, withinVehicleLimit: true, goingBankrupt: false },
    ];
    expect(stepTakeover(c, cands, timeout)).toEqual({ kind: 'asked', id: 2 });
  });

  it('counts the open offer down by MAX_COMPANIES per tick of this company', () => {
    const c = co(0, -1);
    c.bankruptAsked = maskSet(0, 0);
    stepTakeover(c, [{ id: 1, performance: 1, withinVehicleLimit: true, goingBankrupt: false }], timeout);
    const step = stepTakeover(c, [], timeout);
    expect(step).toEqual({ kind: 'waiting', timeout: timeout - MAX_COMPANIES });
  });

  it('expires the offer when the countdown runs out, then asks the next', () => {
    const c = co(0, -1);
    c.bankruptAsked = maskSet(0, 0);
    const cands = [
      { id: 1, performance: 900, withinVehicleLimit: true, goingBankrupt: false },
      { id: 2, performance: 100, withinVehicleLimit: true, goingBankrupt: false },
    ];
    expect(stepTakeover(c, cands, timeout)).toEqual({ kind: 'asked', id: 1 });
    let step = stepTakeover(c, cands, timeout);
    let guard = 0;
    while (step.kind === 'waiting' && guard++ < 1000) step = stepTakeover(c, cands, timeout);
    expect(step).toEqual({ kind: 'expired' });
    // The next tick moves on to the second-best, who has not been asked.
    expect(stepTakeover(c, cands, timeout)).toEqual({ kind: 'asked', id: 2 });
  });

  it('marks the mask exhausted when nobody qualifies', () => {
    const c = co(0, -1);
    c.bankruptAsked = maskSet(0, 0);
    expect(stepTakeover(c, [], timeout)).toEqual({ kind: 'exhausted' });
    expect(c.bankruptAsked).toBe(MASK_ALL);
    // And stays exhausted.
    expect(stepTakeover(c, [
      { id: 1, performance: 9, withinVehicleLimit: true, goingBankrupt: false },
    ], timeout)).toEqual({ kind: 'exhausted' });
  });
});

describe('S4 vehicle-limit check (company_cmd.cpp:690-705)', () => {
  const limits = { trains: 10, road: 10, ships: 10, aircraft: 5 };
  const v = (trains: number, road = 0, ships = 0, aircraft = 0) => ({ trains, road, ships, aircraft });

  it('passes when the merged fleets fit', () => {
    expect(checkTakeoverVehicleLimit(v(4), v(6), limits)).toBe(true);
  });

  it('fails when any single type would overflow', () => {
    expect(checkTakeoverVehicleLimit(v(4), v(7), limits)).toBe(false);
    expect(checkTakeoverVehicleLimit(v(0, 0, 0, 3), v(0, 0, 0, 3), limits)).toBe(false);
  });
});

describe('S4 CmdBuyCompany (economy.cpp:2013-2060)', () => {
  const price = { hostile: 500000 };

  it('refuses a company that never offered itself to you', () => {
    const target = co(1, 0);
    target.bankruptValue = 1000;
    const r = buyCompany(co(0, 999999), target, false, price, true);
    expect(r).toMatchObject({ ok: false, error: 'not-offered' });
  });

  it('buys at the frozen bankruptcy price once asked', () => {
    const target = co(1, 0);
    target.bankruptValue = 1000;
    target.bankruptAsked = maskSet(0, 0);
    const r = buyCompany(co(0, 999999), target, false, price, true);
    expect(r).toEqual({ ok: true, cost: 1000, hostile: false });
  });

  it('downgrades a hostile bid to the bankruptcy price when already offered', () => {
    const target = co(1, 0);
    target.isAi = true;
    target.bankruptValue = 1000;
    target.bankruptAsked = maskSet(0, 0);
    const r = buyCompany(co(0, 999999), target, true, price, true);
    // The cheaper frozen price, not the live 500000.
    expect(r).toEqual({ ok: true, cost: 1000, hostile: false });
  });

  it('prices an unoffered AI company at the live hostile value', () => {
    const target = co(1, 0);
    target.isAi = true;
    const r = buyCompany(co(0, 999999), target, true, price, true);
    expect(r).toEqual({ ok: true, cost: 500000, hostile: true });
  });

  it('refuses a hostile takeover of a human company', () => {
    const target = co(1, 0); // isAi false
    expect(buyCompany(co(0, 9), target, true, price, true))
      .toMatchObject({ ok: false, error: 'not-ai' });
  });

  it('refuses buying yourself', () => {
    const me = co(0, 9);
    me.isAi = true;
    expect(buyCompany(me, me, true, price, true)).toMatchObject({ ok: false, error: 'self' });
  });

  it('refuses when the merged fleet would be too large', () => {
    const target = co(1, 0);
    target.isAi = true;
    expect(buyCompany(co(0, 9), target, true, price, false))
      .toMatchObject({ ok: false, error: 'too-many-vehicles' });
  });

  it('refuses a company that does not exist', () => {
    expect(buyCompany(co(0, 9), null, true, price, true))
      .toMatchObject({ ok: false, error: 'no-such-company' });
  });
});

describe('S4 livery (company_cmd.cpp:1094-1170)', () => {
  it('non-default schemes follow the default until set explicitly', () => {
    const c = new Company(0);
    c.livery[LiveryScheme.Default]!.colour1 = Colours.Red;
    c.livery[LiveryScheme.Default]!.colour2 = Colours.Cream;
    updateCompanyLiveries(c);
    expect(c.livery[LiveryScheme.Bus]!.colour1).toBe(Colours.Red);
    expect(c.livery[LiveryScheme.FreightShip]!.colour2).toBe(Colours.Cream);
  });

  it('setting the default primary updates the cached company colour', () => {
    const c = new Company(0);
    expect(setCompanyColour(c, LiveryScheme.Default, true, Colours.Purple)).toEqual({ ok: true });
    expect(c.colour).toBe(Colours.Purple);
    expect(c.livery[LiveryScheme.Steam]!.colour1).toBe(Colours.Purple);
  });

  it('an explicitly set scheme stops following the default', () => {
    const c = new Company(0);
    setCompanyColour(c, LiveryScheme.Default, true, Colours.Purple);
    setCompanyColour(c, LiveryScheme.Bus, true, Colours.Yellow);
    setCompanyColour(c, LiveryScheme.Default, true, Colours.Green);
    expect(c.livery[LiveryScheme.Bus]!.colour1).toBe(Colours.Yellow); // held
    expect(c.livery[LiveryScheme.Steam]!.colour1).toBe(Colours.Green); // followed
  });

  it('clearing a scheme to INVALID_COLOUR falls back to the default', () => {
    const c = new Company(0);
    setCompanyColour(c, LiveryScheme.Default, true, Colours.Green);
    setCompanyColour(c, LiveryScheme.Bus, true, Colours.Yellow);
    setCompanyColour(c, LiveryScheme.Bus, true, INVALID_COLOUR);
    expect(c.livery[LiveryScheme.Bus]!.primaryInUse).toBe(false);
    expect(c.livery[LiveryScheme.Bus]!.colour1).toBe(Colours.Green);
  });

  it('refuses to reset the default scheme to invalid', () => {
    expect(setCompanyColour(new Company(0), LiveryScheme.Default, true, INVALID_COLOUR))
      .toEqual({ ok: false, error: 'default-not-invalid' });
  });

  it('refuses a primary default colour another company already has', () => {
    const a = new Company(0); a.colour = Colours.Red;
    const b = new Company(1);
    expect(setCompanyColour(b, LiveryScheme.Default, true, Colours.Red, [a, b]))
      .toEqual({ ok: false, error: 'colour-taken' });
    // A non-default scheme may still use it.
    expect(setCompanyColour(b, LiveryScheme.Bus, true, Colours.Red, [a, b])).toEqual({ ok: true });
  });

  it('rejects out-of-range schemes and colours', () => {
    const c = new Company(0);
    expect(setCompanyColour(c, LS_END, true, Colours.Red)).toEqual({ ok: false, error: 'bad-scheme' });
    expect(setCompanyColour(c, LiveryScheme.Bus, true, COLOUR_END)).toEqual({ ok: false, error: 'bad-colour' });
  });
});

describe('S4 company faces (table/company_face.h)', () => {
  it('transcribes four styles', () => {
    expect(FACE_STYLES).toHaveLength(4);
    expect(FACE_STYLES.map((s) => s.name)).toEqual([
      'default/face1', 'default/face2', 'default/face3', 'default/face4',
    ]);
  });

  it('reads and writes a bit field', () => {
    const v = { type: 'sprite' as const, position: 0, offset: 9, length: 4, validValues: 12, data: 0 };
    expect(faceBits(0b1011_000000000, v)).toBe(0b1011);
    expect(faceBits(setFaceBits(0, v, 7), v)).toBe(7);
    // Only its own bits move.
    expect(setFaceBits(0xffffffff, v, 0) >>> 0).toBe((0xffffffff & ~(0b1111 << 9)) >>> 0);
  });

  it('wraps a change in both directions', () => {
    const v = { type: 'sprite' as const, position: 0, offset: 0, length: 4, validValues: 12, data: 0 };
    expect(faceBits(changeFaceBits(setFaceBits(0, v, 11), v, 1), v)).toBe(0);
    expect(faceBits(changeFaceBits(setFaceBits(0, v, 0), v, -1), v)).toBe(11);
  });

  it('a hidden feature’s variables are inactive, so their bits are not validated', () => {
    const vars = faceVarsFor(0);
    // Style 1's first toggle is the moustache (offset 3): off clears var 6,
    // on clears vars 7 and 8.
    const off = activeFaceVars(0, vars);
    const on = activeFaceVars(1 << 3, vars);
    expect(off & (1 << 6)).toBe(0);
    expect(on & (1 << 6)).not.toBe(0);
    expect(on & (1 << 7)).toBe(0);
    expect(on & (1 << 8)).toBe(0);
  });

  it('an all-zero face is valid for every style', () => {
    for (let s = 0; s < FACE_STYLES.length; s++) {
      expect(isValidFace(0, faceVarsFor(s))).toBe(true);
    }
  });

  it('an out-of-range active variable makes the face invalid', () => {
    const vars = faceVarsFor(0);
    // Chin: offset 7, length 2, only 4 valid values — so 2 bits can't overflow.
    // Eyebrows: offset 9, length 4, 12 valid values — 12..15 are invalid.
    const eyebrows = vars.find((v) => v.offset === 9 && v.length === 4)!;
    expect(isValidFace(setFaceBits(0, eyebrows, 11), vars)).toBe(true);
    expect(isValidFace(setFaceBits(0, eyebrows, 12), vars)).toBe(false);
  });

  it('scaling repairs an out-of-range face instead of rejecting it', () => {
    const vars = faceVarsFor(0);
    const eyebrows = vars.find((v) => v.offset === 9 && v.length === 4)!;
    const bad = setFaceBits(0, eyebrows, 13);
    expect(isValidFace(bad, vars)).toBe(false);
    const fixed = scaleFaceBits(bad, vars);
    expect(isValidFace(fixed, vars)).toBe(true);
    expect(faceBits(fixed, eyebrows)).toBe(13 % 12);
  });
});

describe('S4 rename + give money', () => {
  it('rejects a duplicate name and accepts a unique one', () => {
    const a = new Company(0); a.name = 'Acme';
    const b = new Company(1);
    expect(renameCompany(b, 'Acme', [a, b])).toEqual({ ok: false, error: 'not-unique' });
    expect(renameCompany(b, 'Beta', [a, b])).toEqual({ ok: true });
    expect(b.name).toBe('Beta');
  });

  it('an empty name resets to the generated one', () => {
    const c = new Company(0); c.name = 'Acme';
    expect(renameCompany(c, '', [])).toEqual({ ok: true });
    expect(c.name).toBe('');
  });

  it('only the excess over the loan may be given away', () => {
    const from = co(0, 150000, 100000); // 50000 free
    const to = co(1, 0);
    expect(giveMoney(from, to, 60000)).toMatchObject({ ok: false, error: 'insufficient-funds' });
    expect(giveMoney(from, to, 50000)).toEqual({ ok: true, amount: 50000 });
    expect(from.money).toBe(100000);
    expect(to.money).toBe(50000);
  });

  it('caps a transfer at 20 million', () => {
    const from = co(0, 999_000_000, 0);
    const to = co(1, 0);
    expect(giveMoney(from, to, 999_000_000)).toEqual({ ok: true, amount: MAX_GIVE_MONEY });
  });

  it('rejects a negative transfer', () => {
    expect(giveMoney(co(0, 999999, 0), co(1, 0), -5)).toMatchObject({ ok: false });
  });
});

describe('S4 town-rating transfer (economy.cpp:363-390)', () => {
  const town = () => ({ ratings: new Map<number, number>(), exclusiveCounter: 0, exclusivity: 0 });

  it('the buyer keeps the better of the two ratings', () => {
    const t = town();
    t.ratings.set(0, 700);
    t.ratings.set(1, 300);
    transferTownRatings(t, 1, 0);
    expect(t.ratings.get(0)).toBe(700);
    expect(t.ratings.has(1)).toBe(false); // old owner reset to RATING_INITIAL
  });

  it('a buyer with no rating inherits the acquired one outright', () => {
    const t = town();
    t.ratings.set(1, 300);
    transferTownRatings(t, 1, 0);
    expect(t.ratings.get(0)).toBe(300);
  });

  it('a missing rating reads back as RATING_INITIAL', () => {
    const t = town();
    t.ratings.set(1, 900);
    transferTownRatings(t, 1, null);
    expect(t.ratings.get(1) ?? RATING_INITIAL).toBe(RATING_INITIAL);
  });

  it('exclusive rights transfer on a buyout but are cancelled on a dissolution', () => {
    const bought = town();
    bought.exclusiveCounter = 5; bought.exclusivity = 1;
    transferTownRatings(bought, 1, 0);
    expect(bought.exclusivity).toBe(0);
    expect(bought.exclusiveCounter).toBe(5);

    const gone = town();
    gone.exclusiveCounter = 5; gone.exclusivity = 1;
    transferTownRatings(gone, 1, null);
    expect(gone.exclusiveCounter).toBe(0);
  });
});

describe('S4 registry', () => {
  it('allocates ascending ids and refuses past MAX_COMPANIES', () => {
    const m = new CompanyManager();
    for (let i = 0; i < MAX_COMPANIES; i++) expect(m.create()?.id).toBe(i);
    expect(m.create()).toBeNull();
  });

  it('reuses a freed id and clears the removed company from every ask mask', () => {
    const m = new CompanyManager();
    m.create(); m.create(); m.create();
    m.get(0)!.bankruptAsked = maskSet(maskSet(0, 0), 1);
    m.remove(1);
    expect(maskHas(m.get(0)!.bankruptAsked, 1)).toBe(false);
    expect(m.create()?.id).toBe(1);
  });

  it('iterates in ascending id order', () => {
    const m = new CompanyManager();
    m.create(); m.create(); m.create();
    m.remove(1);
    m.create();
    expect(m.all().map((c) => c.id)).toEqual([0, 1, 2]);
  });
});

describe('S4 integration: flag-gated, deterministic, round-trips', () => {
  beforeEach(() => { /* ids are per-manager, nothing global to reset */ });

  it('is off by default — no registry, nothing hashed', () => {
    const sim = new Simulation(1);
    expect(sim.state.companiesEnabled).toBe(false);
    expect(sim.state.companies.all()).toHaveLength(0);
    const before = sim.hash();
    sim.run(10);
    const plain = sim.hash();
    expect(plain).not.toBe(before); // the sim did advance
  });

  it('enabling seeds company 0 from the implicit balance', () => {
    const sim = new Simulation(1);
    sim.state.enableCompanies(3);
    const c0 = sim.state.companies.get(0)!;
    expect(c0.money).toBe(sim.state.money);
    expect(c0.loan).toBe(sim.state.loan);
    expect(c0.isAi).toBe(false);
    expect(sim.state.companies.get(1)!.isAi).toBe(true); // rivals are AI
  });

  it('gives each company a distinct starting colour', () => {
    const sim = new Simulation(1);
    sim.state.enableCompanies(4);
    const colours = sim.state.companies.all().map((c) => c.colour);
    expect(new Set(colours).size).toBe(colours.length);
  });

  it('replays identically with the registry on', () => {
    const run = (): string => {
      const sim = new Simulation(11);
      sim.state.enableCompanies(3);
      sim.state.companies.get(1)!.money = -999999;
      sim.run(400);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });

  it('round-trips the registry through save/load', () => {
    const sim = new Simulation(5);
    sim.state.enableCompanies(3);
    const c1 = sim.state.companies.get(1)!;
    c1.money = -500000;
    c1.name = 'Doomed Freight';
    c1.face = { style: 2, bits: 0 };
    setCompanyColour(c1, LiveryScheme.Bus, true, Colours.Orange, sim.state.companies.all());
    c1.monthsOfBankruptcy = 5;
    c1.bankruptAsked = maskSet(0, 1);
    c1.bankruptValue = 4242;

    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.companiesEnabled).toBe(true);
    const l1 = loaded.state.companies.get(1)!;
    expect(l1.name).toBe('Doomed Freight');
    expect(l1.face).toEqual({ style: 2, bits: 0 });
    expect(l1.livery[LiveryScheme.Bus]!.colour1).toBe(Colours.Orange);
    expect(l1.monthsOfBankruptcy).toBe(5);
    expect(l1.bankruptValue).toBe(4242);
    expect(loaded.hash()).toBe(sim.hash());
  });

  it('a bankrupt rival is eventually dissolved by the monthly clock', () => {
    const sim = new Simulation(9);
    sim.state.enableCompanies(3);
    const doomed = sim.state.companies.get(1)!;
    doomed.money = -10_000_000;
    doomed.loan = 100000;
    // 10 in-game months of arrears. The economy ticks a month per 30 days.
    sim.run(DAY_TICKS * 31 * 11);
    expect(sim.state.companies.get(1)).toBeNull();
  });

  it('buy_company transfers the balance and removes the target', () => {
    const sim = new Simulation(4);
    sim.state.enableCompanies(2);
    const buyer = sim.state.companies.get(0)!;
    const target = sim.state.companies.get(1)!;
    target.money = 7777;
    target.bankruptValue = 1000;
    target.bankruptAsked = maskSet(0, 0); // offered to company 0
    const before = buyer.money;

    sim.commands.submit({ type: 'buy_company', tick: sim.state.tick, payload: { target: 1, hostile: 0 } });
    sim.tick();

    expect(sim.state.companies.get(1)).toBeNull();
    expect(buyer.money).toBe(before - 1000 + 7777);
  });

  it('buy_company is a no-op when the registry is off', () => {
    const sim = new Simulation(4);
    const before = sim.state.money;
    sim.commands.submit({ type: 'buy_company', tick: sim.state.tick, payload: { target: 1, hostile: 1 } });
    sim.tick();
    expect(sim.state.money).toBe(before);
  });
});
