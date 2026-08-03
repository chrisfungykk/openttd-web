/**
 * Track W — parity windows on the pixel engine. Each reads sim state and renders
 * a snapshot; presentation-only. Spec docs/spec/33-windows.md.
 */

import { str } from '../lang/strings';
import { PixWindow, type PixWindowManager } from './window';
import { vbox, hbox, label, textBtn } from './widget';
import type { Simulation } from '../../sim';

const W = 260;
const line = (text: string) => label(text, { minWidth: W, minHeight: 14 });
const money = (n: number): string =>
  `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;

/** W1 — news / message history. */
export function openNews(mgr: PixWindowManager, sim: Simulation): PixWindow {
  const items = [...sim.state.news.items].reverse().slice(0, 20);
  const rows = items.length
    ? items.map((it) => line(`[${it.tick}] ${it.text ?? `news #${it.type}`}`))
    : [line('(no news yet)')];
  return add(mgr, 'News', 150, 90, [label(str('STR_MESSAGE_HISTORY'), { minWidth: W, minHeight: 16 }), ...rows]);
}

/** W3 — finance graphs + company league. */
export function openGraphs(mgr: PixWindowManager, sim: Simulation): PixWindow {
  const led = sim.state.ledger;
  const quarters = [led.cur, ...led.old].slice(0, 6);
  const rows = quarters.map((q, i) =>
    line(`Q-${i}:  income ${money(q.income)}   expenses ${money(q.expenses)}`),
  );
  const mm = led.incomeMinMax();
  return add(mgr, 'Finances', 160, 100, [
    label(str('STR_INCOME_GRAPH'), { minWidth: W, minHeight: 16 }),
    ...rows,
    line(`min/max quarterly net: ${money(mm.min)} / ${money(mm.max)}`),
    line(`cash ${money(sim.state.money)}   loan ${money(sim.state.loan)}`),
  ]);
}

/** W4 — subsidies. */
export function openSubsidies(mgr: PixWindowManager, sim: Simulation): PixWindow {
  const subs = sim.state.subsidyManager?.subsidies ?? [];
  const rows = subs.length
    ? subs.map((s) =>
        line(
          `${s.cargo}: ind ${s.srcIndustry}→${s.dstIndustry}  ${s.awarded ? 'AWARDED' : 'offer'}  ${s.remaining}mo`,
        ),
      )
    : [line('(no subsidies)')];
  return add(mgr, 'Subsidies', 170, 110, [
    label(str('STR_SUBSIDIES'), { minWidth: W, minHeight: 16 }),
    ...rows,
  ]);
}

/** W4 — company window incl. Build HQ. */
export function openCompany(
  mgr: PixWindowManager,
  sim: Simulation,
  hooks: {
    setTool: (kind: string) => void;
    /** Q6 (spec 97 §4): company_gui.cpp:2173-2178's two name buttons. */
    rename?: (kind: string, currentName: string, payload: Record<string, number | string>) => void;
  },
): PixWindow {
  // The local company, when the multi-company registry is on (S4). Without it
  // the single implicit company has no stored name, so the dialog opens empty
  // and the command still applies — which is the pre-S4 shape.
  const co = () => sim.state.companies.all()[0];
  const win = add(mgr, 'Company', 180, 120, [
    label(str('STR_COMPANY'), { minWidth: W, minHeight: 16 }),
    line(`cash ${money(sim.state.money)}`),
    line(`loan ${money(sim.state.loan)}`),
    line(`HQ: ${sim.state.hqTile === null ? 'not built' : `tile ${sim.state.hqTile}`}`),
    hbox([textBtn(1, str('STR_BUILD_HQ'), { minWidth: W, minHeight: 18 })], { space: 2 }),
    hbox([
      textBtn(2, str('STR_COMPANY_NAME'), { minWidth: 92, minHeight: 18 }),
      textBtn(3, str('STR_PRESIDENT'), { minWidth: 92, minHeight: 18 }),
    ], { space: 2 }),
  ]);
  win.onClick(1, () => hooks.setTool('hq'));
  win.onClick(2, () => hooks.rename?.('company', co()?.name ?? '', { id: co()?.id ?? 0 }));
  win.onClick(3, () => hooks.rename?.('president', co()?.presidentName ?? '', { id: co()?.id ?? 0 }));
  return win;
}

/** W2 — settings (opt-in sim flags) + save. */
export function openSettings(
  mgr: PixWindowManager,
  sim: Simulation,
  hooks: {
    onSave: () => void;
    /** UI-I5: route a settings toggle through the command stream (no direct mutation). */
    submit: (type: string, payload: Record<string, number | string>) => void;
  },
): PixWindow {
  const s = sim.state;
  const btn = (id: number, text: string) => textBtn(id, text, { minWidth: W, minHeight: 18 });
  // Live label read-back: the button text carries the flag's current state, and
  // a refresh provider rebuilds it (day-boundary) after the set_setting lands.
  const onOff = (v: boolean): string => (v ? '[on]' : '[off]');
  const build = (): Parameters<typeof vbox>[0] => [
    label(str('STR_SETTINGS'), { minWidth: W, minHeight: 16 }),
    line('Toggle optional mechanics:'),
    hbox([btn(1, `Train breakdowns ${onOff(s.trainManager.breakdownsEnabled)}`)], { space: 2 }),
    hbox([btn(2, `Aircraft terminal FSM ${onOff(s.waterAir.airportFsmDepthEnabled)}`)], { space: 2 }),
    hbox([btn(4, `Town builds ${onOff(s.townManager.townBuildsEnabled)}`)], { space: 2 }),
    hbox([btn(3, 'Save game')], { space: 2 }),
  ];
  const win = new PixWindow(vbox(build(), { space: 2, pad: [3, 3, 3, 3] }), { title: str('STR_SETTINGS'), x: 190, y: 130 });
  win.refresh = (): void => win.applyContent(vbox(build(), { space: 2, pad: [3, 3, 3, 3] }));
  // UI-I5: read the current flag, then submit set_setting with the toggled value
  // (windows_w.ts previously mutated state directly — a desync-risk bypass).
  const toggle = (key: string, cur: boolean): void =>
    hooks.submit('set_setting', { key, value: cur ? 0 : 1 });
  win.onClick(1, () => toggle('breakdowns', s.trainManager.breakdownsEnabled));
  win.onClick(2, () => toggle('airportFsm', s.waterAir.airportFsmDepthEnabled));
  win.onClick(4, () => toggle('townBuilds', s.townManager.townBuildsEnabled));
  win.onClick(3, () => hooks.onSave());
  mgr.add(win);
  return win;
}

/** W6 — help / hotkeys. */
export function openHelp(mgr: PixWindowManager): PixWindow {
  return add(mgr, 'Help', 200, 140, [
    label(str('STR_HOTKEYS'), { minWidth: W, minHeight: 16 }),
    line('Space pause · 1/2/4 speed · P perf'),
    line('Land/Rail/Road/Water/Air build toolbars'),
    line('Left-drag build · right-click / Esc cancel'),
    line('T/G terraform · X demolish · B tree'),
  ]);
}

function add(
  mgr: PixWindowManager,
  title: string,
  x: number,
  y: number,
  children: Parameters<typeof vbox>[0],
): PixWindow {
  const win = new PixWindow(vbox(children, { space: 2, pad: [3, 3, 3, 3] }), { title, x, y });
  mgr.add(win);
  return win;
}
