/**
 * K4 (Economy extras): engine previews, the town/passenger subsidy variants,
 * CmdSetCompanyMaxLoan, and CmdGiveMoney's command wiring. Everything new here
 * is opt-in (a boolean flag off by default), so a chunk of these tests exist
 * specifically to prove the flag actually gates behaviour rather than merely
 * existing.
 */

import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { saveGame, loadGame } from '../../src/sim/save';
import { ClearGround, makeClear } from '../../src/sim/clear';
import {
  EnginePreviewManager, PREVIEW_WAIT_DAYS, DAYS_IN_YEAR,
  type PreviewEngineInput, type PreviewCompanyInput, type PreviewOutcome,
} from '../../src/sim/engine_preview';
import {
  SubsidyManager, type Subsidy, type SubsidyIndustry, type SubsidyTown,
} from '../../src/sim/subsidy';
import {
  Company, setCompanyMaxLoan, COMPANY_MAX_LOAN_DEFAULT, MAX_LOAN_LIMIT,
  decayBlockPreview,
} from '../../src/sim/companies';

const dist1d = (a: number, b: number): number => Math.abs(a - b);

/* ------------------------------------------------------------ engine previews */

describe('EnginePreviewManager', () => {
  it('disabled manager: monthlyLoop/dailyLoop are no-ops (opt-in guard)', () => {
    const m = new EnginePreviewManager();
    const engines: PreviewEngineInput[] = [{ id: 'rail:9', introDate: 0 }];
    const companies: PreviewCompanyInput[] = [{ id: 0, performanceHistory: 1, usesType: true, blocked: false }];
    m.monthlyLoop(1000, engines);
    m.dailyLoop(engines, companies);
    expect(m.get('rail:9')).toBeNull();
    expect(m.canBuild('rail:9', 0)).toBe(false);
  });

  it('runs the full pending → preview → offer → accept → general-release cycle', () => {
    const events: PreviewOutcome[] = [];
    const m = new EnginePreviewManager();
    m.enable();
    m.onEvent = (o) => events.push(o);
    const engines: PreviewEngineInput[] = [{ id: 'rail:9', introDate: 100 }];
    const companies: PreviewCompanyInput[] = [
      { id: 0, performanceHistory: 50, usesType: true, blocked: false },
      { id: 1, performanceHistory: 80, usesType: true, blocked: false }, // best performer
    ];

    m.monthlyLoop(50, engines); // before introDate: still pending
    expect(m.get('rail:9')!.status).toBe('pending');

    m.monthlyLoop(100, engines); // introDate reached: preview starts
    expect(m.get('rail:9')!.status).toBe('preview');

    m.dailyLoop(engines, companies); // GetPreviewCompany: best history first
    expect(m.get('rail:9')!.previewCompany).toBe(1);

    expect(m.accept('rail:9', 0)).toBe(false); // not the offered company
    expect(m.accept('rail:9', 1)).toBe(true);
    expect(m.canBuild('rail:9', 1)).toBe(true);
    expect(m.canBuild('rail:9', 0)).toBe(false);

    // General release is one year after introDate regardless of uptake.
    m.monthlyLoop(100 + DAYS_IN_YEAR - 1, engines);
    expect(m.get('rail:9')!.status).toBe('preview');
    m.monthlyLoop(100 + DAYS_IN_YEAR, engines);
    expect(m.get('rail:9')!.status).toBe('available');
    expect(m.canBuild('rail:9', 0)).toBe(true); // now everyone can build it

    expect(events.map((e) => e.kind)).toEqual(['started', 'offered', 'accepted', 'available']);
  });

  it('times out an unanswered offer and rotates to the next-best candidate', () => {
    const m = new EnginePreviewManager();
    m.enable();
    const engines: PreviewEngineInput[] = [{ id: 'rail:9', introDate: 0 }];
    const companies: PreviewCompanyInput[] = [
      { id: 0, performanceHistory: 80, usesType: true, blocked: false }, // asked first
      { id: 1, performanceHistory: 50, usesType: true, blocked: false },
    ];
    m.monthlyLoop(0, engines);
    m.dailyLoop(engines, companies);
    expect(m.get('rail:9')!.previewCompany).toBe(0);

    for (let d = 0; d < PREVIEW_WAIT_DAYS; d++) m.dailyLoop(engines, companies);
    expect(m.get('rail:9')!.previewCompany).toBe(-1); // just timed out

    m.dailyLoop(engines, companies); // rotates to the only other candidate
    expect(m.get('rail:9')!.previewCompany).toBe(1);
  });

  it('decline (non-upstream) fast-forwards to the same rotation a timeout would reach', () => {
    const m = new EnginePreviewManager();
    m.enable();
    const engines: PreviewEngineInput[] = [{ id: 'rail:9', introDate: 0 }];
    const companies: PreviewCompanyInput[] = [
      { id: 0, performanceHistory: 80, usesType: true, blocked: false },
      { id: 1, performanceHistory: 50, usesType: true, blocked: false },
    ];
    m.monthlyLoop(0, engines);
    m.dailyLoop(engines, companies);
    expect(m.get('rail:9')!.previewCompany).toBe(0);

    expect(m.decline('rail:9', 1)).toBe(false); // not the offered company
    expect(m.decline('rail:9', 0)).toBe(true);
    expect(m.get('rail:9')!.previewCompany).toBe(-1);

    m.dailyLoop(engines, companies);
    expect(m.get('rail:9')!.previewCompany).toBe(1); // same rotation a timeout would have produced
  });

  it('exhausts when every candidate has been asked or is blocked', () => {
    const m = new EnginePreviewManager();
    m.enable();
    const engines: PreviewEngineInput[] = [{ id: 'rail:9', introDate: 0 }];
    const companies: PreviewCompanyInput[] = [{ id: 0, performanceHistory: 10, usesType: true, blocked: false }];
    m.monthlyLoop(0, engines);
    m.dailyLoop(engines, companies); // offered to 0
    m.decline('rail:9', 0);
    m.dailyLoop(engines, companies); // no one left to ask
    expect(m.get('rail:9')!.status).toBe('preview'); // release still waits for the year mark
    expect(m.get('rail:9')!.previewCompany).toBe(-1);
  });

  it('blocks the company that held (but never built) the engine at general release', () => {
    const events: PreviewOutcome[] = [];
    const m = new EnginePreviewManager();
    m.enable();
    m.onEvent = (o) => events.push(o);
    const engines: PreviewEngineInput[] = [{ id: 'rail:9', introDate: 0 }];
    const companies: PreviewCompanyInput[] = [{ id: 3, performanceHistory: 10, usesType: true, blocked: false }];
    m.monthlyLoop(0, engines);
    m.dailyLoop(engines, companies);
    m.accept('rail:9', 3);
    m.monthlyLoop(DAYS_IN_YEAR, engines);
    const released = events.find((e) => e.kind === 'available');
    expect(released).toMatchObject({ kind: 'available', blockCompany: 3 });
  });

  it('wagons and type-disabled engines never enter the preview stage', () => {
    const m = new EnginePreviewManager();
    m.enable();
    const engines: PreviewEngineInput[] = [
      { id: 'rail:wagon', introDate: 0, isWagon: true },
      { id: 'rail:disabled', introDate: 0, typeDisabled: true },
      { id: 'rail:nopreview', introDate: 0, noPreview: true },
    ];
    m.monthlyLoop(0, engines);
    for (const e of engines) expect(m.get(e.id)!.status).toBe('pending');
    // But they still generally release a year on, same as anything else.
    m.monthlyLoop(DAYS_IN_YEAR, engines);
    for (const e of engines) expect(m.get(e.id)!.status).toBe('available');
  });

  it('serialize/restore round-trips the offer state', () => {
    const m = new EnginePreviewManager();
    m.enable();
    const engines: PreviewEngineInput[] = [{ id: 'rail:9', introDate: 0 }];
    const companies: PreviewCompanyInput[] = [{ id: 0, performanceHistory: 10, usesType: true, blocked: false }];
    m.monthlyLoop(0, engines);
    m.dailyLoop(engines, companies);
    m.accept('rail:9', 0);

    const m2 = new EnginePreviewManager();
    m2.restore(m.serialize());
    expect(m2.enabled).toBe(true);
    expect(m2.get('rail:9')).toEqual(m.get('rail:9'));
    expect(m2.canBuild('rail:9', 0)).toBe(true);
  });
});

/* --------------------------------------------------------------- companies */

describe('setCompanyMaxLoan (CmdSetCompanyMaxLoan, misc_cmd.cpp:125-143)', () => {
  it('sets a loan cap rounded down to the nearest LOAN_ROUNDING_INTERVAL', () => {
    const c = new Company(0);
    expect(setCompanyMaxLoan(c, 1234567, 300000)).toEqual({ ok: true });
    expect(c.maxLoan).toBe(1230000);
  });

  it('the sentinel resets to the supplied difficulty default, skipping the range check', () => {
    const c = new Company(0);
    c.maxLoan = 999999;
    expect(setCompanyMaxLoan(c, COMPANY_MAX_LOAN_DEFAULT, 500000)).toEqual({ ok: true });
    expect(c.maxLoan).toBe(500000);
  });

  it('rejects a negative amount', () => {
    const c = new Company(0);
    expect(setCompanyMaxLoan(c, -1000, 300000)).toEqual({ ok: false, error: 'out-of-range' });
  });

  it('rejects an amount above MAX_LOAN_LIMIT', () => {
    const c = new Company(0);
    expect(setCompanyMaxLoan(c, MAX_LOAN_LIMIT + 10000, 300000)).toEqual({ ok: false, error: 'out-of-range' });
  });

  it('rejects a missing company', () => {
    expect(setCompanyMaxLoan(null, 0, 300000)).toEqual({ ok: false, error: 'no-such-company' });
  });
});

describe('decayBlockPreview (economy.cpp:688)', () => {
  it('decrements once per call, floors at zero', () => {
    const c = new Company(0);
    c.blockPreview = 2;
    decayBlockPreview(c);
    expect(c.blockPreview).toBe(1);
    decayBlockPreview(c);
    expect(c.blockPreview).toBe(0);
    decayBlockPreview(c);
    expect(c.blockPreview).toBe(0);
  });
});

/* ---------------------------------------------------------- subsidy variants */

const TOWNS: SubsidyTown[] = [
  { id: 1, tile: 0, population: 1000, produces: ['goods'], accepts: [] },
  { id: 2, tile: 10, population: 1000, produces: [], accepts: ['goods'] },
];
const INDS: SubsidyIndustry[] = [
  { id: 5, tile: 20, produces: [], accepts: ['goods'] },
];

describe('SubsidyManager town/passenger variants (K4)', () => {
  it('off by default: passing towns/passengerCargoes has zero effect (opt-in guard)', () => {
    const legacy = new SubsidyManager(0x777);
    const withExtras = new SubsidyManager(0x777);
    for (let mo = 0; mo < 300; mo++) {
      legacy.monthlyLoop(INDS, dist1d);
      withExtras.monthlyLoop(INDS, dist1d, TOWNS, ['passengers']);
    }
    expect(withExtras.subsidies).toEqual(legacy.subsidies);
    expect(withExtras.serialize().rngState).toEqual(legacy.serialize().rngState);
  });

  it('creates a town-to-town passenger subsidy once enabled', () => {
    const m = new SubsidyManager(0xabc);
    m.enableSubsidyVariants();
    let offer: Subsidy | undefined;
    for (let mo = 0; mo < 2000 && !offer; mo++) {
      m.monthlyLoop([], dist1d, TOWNS, ['passengers']);
      offer = m.subsidies.find((s) => s.srcIsTown && s.dstIsTown);
    }
    expect(offer).toBeDefined();
    expect(offer!.cargo).toBe('passengers');
    expect(offer!.srcIndustry === 1 || offer!.srcIndustry === 2).toBe(true);
  });

  it('creates a town-source cargo subsidy (destination town or industry)', () => {
    const m = new SubsidyManager(0xdef);
    m.enableSubsidyVariants();
    let found = false;
    for (let mo = 0; mo < 3000 && !found; mo++) {
      m.monthlyLoop(INDS, dist1d, TOWNS, ['passengers']);
      found = m.subsidies.some((s) => s.srcIsTown && s.cargo === 'goods');
    }
    expect(found).toBe(true);
  });

  it('a passenger route never crosses a town below SUBSIDY_PAX_MIN_POPULATION', () => {
    const smallTowns: SubsidyTown[] = [
      { id: 1, tile: 0, population: 10, produces: [], accepts: [] },
      { id: 2, tile: 5, population: 10, produces: [], accepts: [] },
    ];
    const m = new SubsidyManager(0x2468);
    m.enableSubsidyVariants();
    for (let mo = 0; mo < 500; mo++) m.monthlyLoop([], dist1d, smallTowns, ['passengers']);
    expect(m.subsidies.length).toBe(0);
  });

  it('serialize/restore persists the variants flag', () => {
    const m = new SubsidyManager(1);
    m.enableSubsidyVariants();
    const m2 = new SubsidyManager(1);
    m2.restore(m.serialize());
    expect(m2.subsidyVariantsEnabled).toBe(true);
  });
});

/* --------------------------------------------------------- give_money command */

describe('give_money command (CmdGiveMoney, company_cmd.cpp:1316-1343)', () => {
  it('transfers money between two registry companies, mirroring company 0 into the legacy field', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.enableCompanies(2);
    sim.state.companies.get(0)!.money = 200000; // distinct from the 100000 default so the mirror is provable
    sim.commands.submit({ tick: 0, type: 'give_money', payload: { dest: 1, amount: 50000 } });
    sim.run(1);
    expect(sim.state.companies.get(0)!.money).toBe(150000);
    expect(sim.state.companies.get(1)!.money).toBe(150000);
    expect(sim.state.money).toBe(150000); // company 0 mirrored into the legacy field, not left at the stale 100000 default
  });

  it('rejects a transfer that would dip into the loan (no-op)', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.enableCompanies(2);
    const from = sim.state.companies.get(0)!;
    from.money = 100000; from.loan = 100000; // 0 free
    sim.commands.submit({ tick: 0, type: 'give_money', payload: { dest: 1, amount: 5000 } });
    sim.run(1);
    expect(sim.state.companies.get(0)!.money).toBe(100000);
    expect(sim.state.companies.get(1)!.money).toBe(100000);
  });

  it('no-ops when companies are disabled (opt-in guard)', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.commands.submit({ tick: 0, type: 'give_money', payload: { dest: 1, amount: 5000 } });
    sim.run(1);
    expect(sim.state.money).toBe(100000); // untouched
  });
});

/* ------------------------------------------------------ set_company_max_loan command */

describe('set_company_max_loan command', () => {
  it('updates the target company and mirrors company 0 into the legacy field', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.enableCompanies(2);
    sim.commands.submit({ tick: 0, type: 'set_company_max_loan', payload: { company: 0, amount: 1234567 } });
    sim.run(1);
    expect(sim.state.companies.get(0)!.maxLoan).toBe(1230000);
    expect(sim.state.maxLoan).toBe(1230000);
  });

  it('does not mirror when targeting a non-zero company', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.enableCompanies(2);
    sim.commands.submit({ tick: 0, type: 'set_company_max_loan', payload: { company: 1, amount: 1230000 } });
    sim.run(1);
    expect(sim.state.companies.get(1)!.maxLoan).toBe(1230000);
    expect(sim.state.maxLoan).toBe(300000); // legacy field untouched
  });

  it('an out-of-range amount leaves maxLoan untouched', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.enableCompanies(2);
    sim.commands.submit({ tick: 0, type: 'set_company_max_loan', payload: { company: 0, amount: -5 } });
    sim.run(1);
    expect(sim.state.companies.get(0)!.maxLoan).toBe(300000);
  });

  it('no-ops when companies are disabled (opt-in guard)', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.commands.submit({ tick: 0, type: 'set_company_max_loan', payload: { company: 0, amount: 1230000 } });
    sim.run(1);
    expect(sim.state.maxLoan).toBe(300000);
  });
});

/* ------------------------------------------------------- engine preview commands */

describe('want_engine_preview / decline_engine_preview commands', () => {
  it('accepts an open offer for the local company', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.enableCompanies(2);
    sim.state.enableEnginePreviews();
    // Seed the manager directly with a live offer to company 0 (bypassing the
    // daily/monthly tick, which isn't wired into the live sim loop this phase —
    // see the report for why simulation.ts can't be touched here).
    const mgr = sim.state.enginePreviewManager!;
    mgr.monthlyLoop(0, [{ id: 'rail:0', introDate: 0 }]);
    mgr.dailyLoop([{ id: 'rail:0' }], [{ id: 0, performanceHistory: 1, usesType: true, blocked: false }]);
    expect(mgr.get('rail:0')!.previewCompany).toBe(0);

    sim.commands.submit({ tick: 0, type: 'want_engine_preview', payload: { kind: 'rail', id: 0 } });
    sim.run(1);
    expect(mgr.canBuild('rail:0', 0)).toBe(true);
  });

  it('declines an open offer for the local company', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.enableCompanies(2);
    sim.state.enableEnginePreviews();
    const mgr = sim.state.enginePreviewManager!;
    mgr.monthlyLoop(0, [{ id: 'rail:0', introDate: 0 }]);
    mgr.dailyLoop([{ id: 'rail:0' }], [{ id: 0, performanceHistory: 1, usesType: true, blocked: false }]);

    sim.commands.submit({ tick: 0, type: 'decline_engine_preview', payload: { kind: 'rail', id: 0 } });
    sim.run(1);
    expect(mgr.get('rail:0')!.previewCompany).toBe(-1);
  });

  it('no-ops when engine previews are not enabled (opt-in guard)', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    sim.state.enableCompanies(2);
    expect(() => {
      sim.commands.submit({ tick: 0, type: 'want_engine_preview', payload: { kind: 'rail', id: 0 } });
      sim.run(1);
    }).not.toThrow();
    expect(sim.state.enginePreviewManager).toBeNull();
  });
});

/* ------------------------------------------------------------- determinism */

describe('K4 determinism: disabled subsystems never perturb the hash', () => {
  it('registering the new commands (unused, flags off) does not change the run hash', () => {
    const run = (withCommands: boolean): string => {
      const sim = new Simulation(0xf00d, { mapSizeX: 64, mapSizeY: 64 });
      const s = sim.state;
      s.map.height.fill(2);
      for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
      s.industryManager.generate(4);
      if (withCommands) {
        sim.commands.submit({ tick: 5, type: 'give_money', payload: { dest: 1, amount: 1000 } });
        sim.commands.submit({ tick: 5, type: 'set_company_max_loan', payload: { company: 0, amount: 500000 } });
        sim.commands.submit({ tick: 5, type: 'want_engine_preview', payload: { kind: 'rail', id: 0 } });
        sim.commands.submit({ tick: 5, type: 'decline_engine_preview', payload: { kind: 'rail', id: 0 } });
      }
      sim.run(200);
      return sim.hash();
    };
    expect(run(true)).toBe(run(false));
  });

  it('subsidy variants stay off (and thus hash-identical) unless enableSubsidyVariants is called', () => {
    const run = (variants: boolean): string => {
      const sim = new Simulation(0xbeef2, { mapSizeX: 64, mapSizeY: 64 });
      const s = sim.state;
      s.map.height.fill(2);
      for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
      s.industryManager.generate(8);
      s.enableSubsidies();
      if (variants) s.enableSubsidyVariants();
      sim.run(74 * 30 * 12); // a game year of monthly ticks
      return sim.hash();
    };
    // The live monthly tick (simulation.ts) only ever calls the 2-arg legacy
    // shape, so subsidyVariantsEnabled currently has no path to fire in a real
    // run — proving the flag is inert (not just "off by default") until a
    // future phase wires towns/passengerCargoes into that call site.
    expect(run(true)).toBe(run(false));
  });
});

/* --------------------------------------------------------------- save round-trip */

describe('K4 save round-trip', () => {
  it('engine previews, blockPreview, and subsidy variants all survive a round-trip', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    const s = sim.state;
    s.map.height.fill(2);
    for (let t = 0; t < s.map.size; t++) makeClear(s.map, t, ClearGround.Grass, 0);
    s.enableCompanies(2);
    s.enableEnginePreviews();
    s.enableSubsidies();
    s.enableSubsidyVariants();
    s.companies.get(0)!.blockPreview = 7;

    const mgr = s.enginePreviewManager!;
    mgr.monthlyLoop(0, [{ id: 'rail:0', introDate: 0 }]);
    mgr.dailyLoop([{ id: 'rail:0' }], [{ id: 0, performanceHistory: 1, usesType: true, blocked: false }]);
    mgr.accept('rail:0', 0);

    sim.run(5);
    const loaded = loadGame(saveGame(sim));

    expect(loaded.state.companies.get(0)!.blockPreview).toBe(7);
    expect(loaded.state.subsidyManager!.subsidyVariantsEnabled).toBe(true);
    expect(loaded.state.enginePreviewManager).not.toBeNull();
    expect(loaded.state.enginePreviewManager!.get('rail:0')).toEqual(mgr.get('rail:0'));
    expect(loaded.state.enginePreviewManager!.canBuild('rail:0', 0)).toBe(true);
    expect(loaded.hash()).toBe(sim.hash());
  });

  it('a save with none of the K4 subsystems enabled keeps the pre-K4 shape (nothing new comes back)', () => {
    const sim = new Simulation(1, { mapSizeX: 64, mapSizeY: 64 });
    const loaded = loadGame(saveGame(sim));
    expect(loaded.state.enginePreviewManager).toBeNull();
    expect(loaded.state.subsidyManager).toBeNull();
    expect(loaded.state.companies.get(0)?.blockPreview ?? 0).toBe(0);
    expect(loaded.hash()).toBe(sim.hash());
  });
});
