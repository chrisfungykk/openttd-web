/**
 * UI design system (U1) — "transit-operations console".
 *
 * OpenTTD's layout DNA (top main toolbar, bottom status bar, draggable windows)
 * rendered as a modern dark control-room panel: railway-signal accents, technical
 * typography, precise thin borders, subtle depth. Injected once at boot as a
 * single <style> + Google Fonts link, so the rest of the UI uses semantic classes
 * instead of inline styles.
 */

const FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&display=swap';

const CSS = `
:root {
  --bg-0: #0b0f14;      /* deepest — page */
  --bg-1: #11161d;      /* panel */
  --bg-2: #171e27;      /* elevated */
  --bg-3: #1e2733;      /* control / hover */
  --line: #2a3644;      /* hairline border */
  --line-2: #38485a;    /* stronger border */
  --ink: #e8eef5;       /* primary text */
  --ink-dim: #93a1b0;   /* secondary text */
  --ink-faint: #5f6f7e; /* tertiary */
  --go: #3fd17a;        /* signal green */
  --go-soft: #3fd17a22;
  --amber: #f2b134;     /* caution amber */
  --red: #ff5c5c;       /* danger */
  --cyan: #4fd0e0;      /* accent / links */
  --shadow: 0 10px 40px -8px rgba(0,0,0,.7), 0 2px 8px rgba(0,0,0,.5);
  --font-display: 'Chakra Petch', ui-sans-serif, sans-serif;
  --font-mono: 'IBM Plex Mono', ui-monospace, monospace;
  --font-sans: 'IBM Plex Sans', ui-sans-serif, sans-serif;
  --r: 8px;
}

* { box-sizing: border-box; }

/* ---- ambient page ---- */
/* U8: the whole play area opts out of the browser's own touch gestures, or a
 * one-finger drag is claimed as a page scroll before our pointer handlers see
 * the second move. */
#app { background: var(--bg-0); touch-action: none; }
#app canvas { touch-action: none; }

/* subtle isometric grid backdrop shared by landing + game chrome */
.ottd-grid-bg {
  background-image:
    linear-gradient(var(--line) 1px, transparent 1px),
    linear-gradient(90deg, var(--line) 1px, transparent 1px);
  background-size: 28px 28px;
  background-position: center;
  opacity: .35;
}

/* ================= LANDING ================= */
.ottd-landing {
  position: absolute; inset: 0; z-index: 100;
  display: grid; place-items: center;
  font-family: var(--font-sans); color: var(--ink);
  background:
    radial-gradient(1200px 700px at 70% -10%, #16324a55, transparent 60%),
    radial-gradient(900px 600px at 10% 110%, #123b2c55, transparent 55%),
    var(--bg-0);
  overflow: hidden;
}
.ottd-landing::before {
  content: ''; position: absolute; inset: -20%;
  background-image:
    linear-gradient(var(--line) 1px, transparent 1px),
    linear-gradient(90deg, var(--line) 1px, transparent 1px);
  background-size: 34px 34px;
  transform: perspective(600px) rotateX(62deg) translateY(6%);
  transform-origin: center bottom;
  opacity: .18;
  mask-image: linear-gradient(to top, #000 0%, transparent 72%);
  animation: gridpan 24s linear infinite;
}
@keyframes gridpan { to { background-position: 0 340px; } }

.ottd-landing-inner {
  position: relative; z-index: 1;
  width: min(920px, 92vw);
  display: grid; gap: 26px;
  animation: rise .7s cubic-bezier(.2,.8,.2,1) both;
}
@keyframes rise { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }

.ottd-brand { display: flex; align-items: center; gap: 16px; }
.ottd-brand .mark {
  width: 52px; height: 52px; border-radius: 12px;
  background: linear-gradient(145deg, #16202b, #0d141b);
  border: 1px solid var(--line-2);
  display: grid; place-items: center;
  box-shadow: inset 0 1px 0 #ffffff10, var(--shadow);
  position: relative;
}
.ottd-brand .mark::after {
  content: ''; width: 22px; height: 22px; border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, var(--go), #157a45);
  box-shadow: 0 0 18px var(--go-soft), 0 0 0 4px #3fd17a1a;
}
.ottd-title {
  font-family: var(--font-display); font-weight: 700;
  font-size: clamp(28px, 4.6vw, 52px); letter-spacing: .5px; line-height: 1;
  margin: 0;
}
.ottd-title small {
  display: block; font-family: var(--font-mono); font-weight: 500;
  font-size: 12px; letter-spacing: 3px; text-transform: uppercase;
  color: var(--go); margin-top: 8px;
}
.ottd-tagline { color: var(--ink-dim); max-width: 46ch; font-size: 14px; line-height: 1.6; }

.ottd-cards { display: grid; grid-template-columns: 1.35fr 1fr; gap: 18px; }
@media (max-width: 720px) { .ottd-cards { grid-template-columns: 1fr; } }

.ottd-card {
  background: linear-gradient(180deg, var(--bg-2), var(--bg-1));
  border: 1px solid var(--line); border-radius: 14px;
  padding: 20px; box-shadow: var(--shadow);
  position: relative; overflow: hidden;
}
.ottd-card::before {
  content: ''; position: absolute; left: 0; top: 0; height: 100%; width: 3px;
  background: linear-gradient(var(--go), #157a45);
}
.ottd-card h3 {
  font-family: var(--font-display); font-weight: 600; font-size: 16px;
  margin: 0 0 4px; letter-spacing: .4px;
}
.ottd-card .hint { color: var(--ink-faint); font-size: 12px; margin-bottom: 16px; }

.ottd-field { display: grid; gap: 6px; margin-bottom: 14px; }
.ottd-field label {
  font-family: var(--font-mono); font-size: 10.5px; letter-spacing: 1.5px;
  text-transform: uppercase; color: var(--ink-dim);
}
.ottd-field .row { display: flex; gap: 8px; }
.ottd-input, .ottd-select {
  width: 100%; background: var(--bg-0); border: 1px solid var(--line-2);
  color: var(--ink); border-radius: 8px; padding: 9px 11px;
  font-family: var(--font-mono); font-size: 13px; outline: none;
  transition: border-color .15s, box-shadow .15s;
}
.ottd-input:focus, .ottd-select:focus { border-color: var(--go); box-shadow: 0 0 0 3px var(--go-soft); }
.ottd-select { appearance: none; cursor: pointer; }

.ottd-btn {
  font-family: var(--font-display); font-weight: 600; letter-spacing: .4px;
  border: 1px solid var(--line-2); background: var(--bg-3); color: var(--ink);
  border-radius: 8px; padding: 10px 14px; cursor: pointer;
  transition: transform .08s, background .15s, border-color .15s, box-shadow .15s;
  display: inline-flex; align-items: center; gap: 8px; justify-content: center;
}
.ottd-btn:hover { background: #26313f; border-color: var(--line-2); }
.ottd-btn:active { transform: translateY(1px); }
.ottd-btn.primary {
  background: linear-gradient(180deg, #2ecf76, #17a457);
  border-color: #38e089; color: #06210f;
  box-shadow: 0 6px 20px -6px #2ecf7688, inset 0 1px 0 #ffffff40;
}
.ottd-btn.primary:hover { filter: brightness(1.06); }
.ottd-btn.ghost { background: transparent; }
.ottd-btn.ghost.active { background: var(--go-soft); color: var(--go); border-color: #3fd17a55; }
.ottd-btn.block { width: 100%; }
.ottd-btn .icon { font-size: 15px; }

.ottd-seedrow { display: flex; gap: 8px; }
.ottd-seedrow .ottd-input { flex: 1; }
.ottd-iconbtn {
  border: 1px solid var(--line-2); background: var(--bg-3); color: var(--ink-dim);
  border-radius: 8px; width: 38px; cursor: pointer; font-size: 14px;
  transition: color .15s, background .15s;
}
.ottd-iconbtn:hover { color: var(--go); background: #26313f; }

.ottd-foot { display: flex; justify-content: space-between; align-items: center;
  color: var(--ink-faint); font-family: var(--font-mono); font-size: 11px; letter-spacing: .5px; }
.ottd-foot a { color: var(--cyan); text-decoration: none; }

/* ================= TOP TOOLBAR ================= */
.ottd-toolbar {
  position: absolute; top: 10px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 4px; z-index: 30;
  padding: 5px; border-radius: 12px;
  background: linear-gradient(180deg, #171e27f2, #0f141bf2);
  border: 1px solid var(--line-2);
  box-shadow: var(--shadow), inset 0 1px 0 #ffffff08;
  backdrop-filter: blur(10px) saturate(1.2);
  font-family: var(--font-sans);
}
.ottd-tgroup { display: flex; gap: 3px; padding: 0 4px; }
.ottd-tgroup + .ottd-tgroup { border-left: 1px solid var(--line); }
.ottd-tbtn {
  position: relative; width: 40px; height: 36px; border-radius: 8px;
  border: 1px solid transparent; background: transparent; color: var(--ink-dim);
  font-size: 17px; cursor: pointer; display: grid; place-items: center;
  transition: background .12s, color .12s, border-color .12s;
}
.ottd-tbtn:hover { background: var(--bg-3); color: var(--ink); border-color: var(--line); }
.ottd-tbtn.active { background: var(--go-soft); color: var(--go); border-color: #3fd17a55; }
.ottd-tbtn[data-tip]::after {
  content: attr(data-tip); position: absolute; top: calc(100% + 8px); left: 50%;
  transform: translateX(-50%) translateY(4px); white-space: nowrap;
  background: #05080c; color: var(--ink); border: 1px solid var(--line-2);
  font-family: var(--font-mono); font-size: 10.5px; letter-spacing: .5px;
  padding: 4px 8px; border-radius: 6px; opacity: 0; pointer-events: none;
  transition: opacity .12s, transform .12s; box-shadow: var(--shadow); z-index: 40;
}
.ottd-tbtn:hover[data-tip]::after { opacity: 1; transform: translateX(-50%) translateY(0); }

/* ================= TOP MENU BAR (Phase C · redesigned Phase M) ================= */
.ottd-menubar {
  position: absolute; top: 0; left: 0; right: 0; height: 40px; z-index: 30;
  display: flex; align-items: center; gap: 3px; padding: 0 8px;
  background: #11161dcc;
  border-bottom: 1px solid var(--line-2);
  box-shadow: 0 6px 24px -10px rgba(0,0,0,.6), inset 0 1px 0 #ffffff0c;
  backdrop-filter: blur(16px) saturate(1.4);
  -webkit-backdrop-filter: blur(16px) saturate(1.4);
  font-family: var(--font-display); font-size: 13px; letter-spacing: .3px;
  user-select: none;
}
/* brand mark — pulsing signal dot */
.ottd-mb-brand { display: flex; align-items: center; padding: 0 8px 0 4px; }
.ottd-mb-brand .dot {
  width: 9px; height: 9px; border-radius: 50%;
  background: radial-gradient(circle at 35% 35%, var(--go), #157a45);
  box-shadow: 0 0 10px var(--go-soft), 0 0 0 3px #3fd17a12;
  animation: mbpulse 3s ease-in-out infinite;
}
@keyframes mbpulse { 0%,100% { opacity: .85; } 50% { opacity: 1; box-shadow: 0 0 16px var(--go), 0 0 0 4px #3fd17a1f; } }
.ottd-mb-menu {
  position: relative; display: flex; align-items: center;
  height: 30px; margin: 0 1px; cursor: pointer;
  color: var(--ink-dim); border: 0; background: transparent; font: inherit;
}
.ottd-mb-menu .mb-head-in {
  display: flex; align-items: center; gap: 7px;
  padding: 0 11px; height: 30px; border-radius: 8px;
  transition: background .14s, color .14s, box-shadow .14s;
}
.ottd-mb-menu:hover .mb-head-in { color: var(--ink); background: #ffffff0a; box-shadow: inset 0 0 0 1px #ffffff0a; }
.ottd-mb-menu.open { color: var(--ink); }
.ottd-mb-menu.open .mb-head-in { background: #ffffff10; box-shadow: inset 0 -2px 0 var(--go), inset 0 0 0 1px #ffffff0d; }
.ottd-mb-menu .mb-ico { opacity: .85; flex: 0 0 auto; }
.ottd-mb-menu .mb-chev { opacity: .55; transition: transform .16s ease, opacity .14s; }
.ottd-mb-menu.open .mb-chev { transform: rotate(180deg); opacity: .9; }
.ottd-menu {
  position: absolute; top: 42px; left: 0; min-width: 210px; z-index: 41;
  display: none; flex-direction: column; padding: 5px;
  background: #141b24f2;
  border: 1px solid var(--line-2); border-radius: 10px;
  box-shadow: var(--shadow);
  backdrop-filter: blur(18px) saturate(1.3);
  -webkit-backdrop-filter: blur(18px) saturate(1.3);
}
.ottd-mb-menu.open .ottd-menu { display: flex; animation: winpop .12s ease-out both; }
.ottd-menuitem {
  display: flex; align-items: center; gap: 10px;
  padding: 0 10px; height: 30px; border-radius: 7px; cursor: pointer;
  color: var(--ink-dim); font: inherit; background: transparent; border: 0; text-align: left;
  transition: background .1s, color .1s;
}
.ottd-menuitem .mb-slot { flex: 0 0 18px; display: grid; place-items: center; opacity: .8; }
.ottd-menuitem .mb-lbl { flex: 1 1 auto; }
.ottd-menuitem:hover, .ottd-menuitem.focus { background: var(--go-soft); color: var(--ink); }
.ottd-menuitem:hover .mb-slot, .ottd-menuitem.focus .mb-slot { color: var(--go); opacity: 1; }
.ottd-menuitem .hk {
  color: var(--ink-faint); font-family: var(--font-mono); font-size: 10.5px;
  border: 1px solid var(--line); border-radius: 5px; padding: 1px 6px; background: #00000030;
}
.ottd-menusep { height: 1px; margin: 5px 10px; background: var(--line); }
/* right-side direct controls (pause / speed) — joined segmented group */
.ottd-mb-ctl {
  display: flex; align-items: stretch; margin-left: auto;
  border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: #00000026;
}
.ottd-mb-ctl .ottd-mb-btn {
  height: 28px; min-width: 34px; padding: 0 10px; border: 0; border-radius: 0;
  background: transparent; color: var(--ink-dim);
  font: inherit; font-size: 12px; cursor: pointer; display: grid; place-items: center;
  transition: background .12s, color .12s;
}
.ottd-mb-ctl .ottd-mb-btn + .ottd-mb-btn { border-left: 1px solid var(--line); }
.ottd-mb-ctl .ottd-mb-btn:hover { color: var(--ink); background: #ffffff0a; }
.ottd-mb-ctl .pause.paused { background: #f5a62322; color: #f5a623; animation: mbpause 1.4s ease-in-out infinite; }
@keyframes mbpause { 0%,100% { background: #f5a62318; } 50% { background: #f5a6233a; } }
.ottd-mb-ctl .speed { font-family: var(--font-mono); min-width: 40px; letter-spacing: .5px; }
.ottd-mb-ctl .speed.active { background: var(--go-soft); color: var(--go); }

/* ================= BOTTOM STATUS BAR ================= */
.ottd-status {
  position: absolute; left: 0; right: 0; bottom: 0; height: 34px; z-index: 25;
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center;
  padding: 0 12px; gap: 12px;
  background: linear-gradient(0deg, #0c1117f7, #10161ef2);
  border-top: 1px solid var(--line-2);
  font-family: var(--font-mono); font-size: 12px; color: var(--ink-dim);
  backdrop-filter: blur(8px);
}
.ottd-status .seg { display: flex; align-items: center; gap: 8px; }
.ottd-status .right { justify-self: end; }
.ottd-status .center { justify-self: center; }
.ottd-status .date { color: var(--ink); letter-spacing: .5px; }
.ottd-status .money { font-weight: 600; }
.ottd-status .money.pos { color: var(--go); }
.ottd-status .money.neg { color: var(--red); }
.ottd-status .chip {
  padding: 2px 8px; border-radius: 999px; border: 1px solid var(--line);
  background: var(--bg-2); color: var(--ink-dim); font-size: 11px;
}
.ottd-status .chip .dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%;
  background: var(--go); margin-right: 6px; box-shadow: 0 0 8px var(--go); vertical-align: middle; }
.ottd-status .co { color: var(--cyan); font-weight: 600; }

/* U1 (spec 47 §6): the HTML window system is retired — every window is drawn by
 * the pixel engine on its own canvas, so .ui-window / .win-* and the table /
 * badge / meter styles those windows used are gone with it. */

/* ================= COMMAND PALETTE (U2) ================= */
.ottd-palette {
  position: absolute; inset: 0; z-index: 120;
  display: grid; justify-items: center; align-items: start;
  padding-top: 14vh;
  background: rgba(6,9,13,.55); backdrop-filter: blur(3px);
}
.ottd-palette-card {
  width: min(620px, 92vw); max-height: 66vh; display: flex; flex-direction: column;
  background: var(--bg-1); border: 1px solid var(--line-2); border-radius: var(--r);
  box-shadow: var(--shadow); overflow: hidden;
}
.ottd-palette .pal-bar {
  display: flex; align-items: center; gap: 10px;
  padding: 12px 14px; border-bottom: 1px solid var(--line);
  background: linear-gradient(180deg, var(--bg-2), var(--bg-1));
}
.ottd-palette .pal-glyph { color: var(--go); font-family: var(--font-mono); font-size: 16px; }
.ottd-palette .pal-input {
  flex: 1; background: transparent; border: 0; outline: none;
  color: var(--ink); font-family: var(--font-sans); font-size: 15px;
}
.ottd-palette .pal-input::placeholder { color: var(--ink-faint); }
.ottd-palette .pal-list { overflow-y: auto; padding: 6px; }
.ottd-palette .pal-row {
  display: grid; grid-template-columns: 92px 1fr auto; align-items: center; gap: 10px;
  padding: 7px 10px; border-radius: 6px; cursor: pointer;
  font-family: var(--font-sans); font-size: 13px; color: var(--ink-dim);
}
.ottd-palette .pal-row.sel { background: var(--bg-3); color: var(--ink); }
.ottd-palette .pal-row.sel .pal-cat { color: var(--go); }
.ottd-palette .pal-cat {
  font-family: var(--font-mono); font-size: 10.5px; letter-spacing: 1px;
  text-transform: uppercase; color: var(--ink-faint); overflow: hidden; text-overflow: ellipsis;
}
.ottd-palette .pal-title { color: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ottd-palette .pal-kb {
  font-family: var(--font-mono); font-size: 11px; color: var(--ink-dim);
  border: 1px solid var(--line-2); border-radius: 4px; padding: 1px 6px; background: var(--bg-0);
}
.ottd-palette .pal-empty {
  padding: 18px; text-align: center; color: var(--ink-faint);
  font-family: var(--font-mono); font-size: 12px;
}
.ottd-palette .pal-hint {
  display: flex; gap: 16px; justify-content: flex-end;
  padding: 8px 14px; border-top: 1px solid var(--line); background: var(--bg-0);
  font-family: var(--font-mono); font-size: 10.5px; color: var(--ink-faint);
}
.ottd-palette .pal-hint kbd {
  display: inline-block; min-width: 16px; text-align: center; margin-right: 4px;
  border: 1px solid var(--line-2); border-radius: 3px; padding: 0 3px;
  background: var(--bg-2); color: var(--ink-dim);
}

/* ================= RESPONSIVE (U8, spec 54 §4) ================= */
/* The bar carries its mode as a class (set from JS at the same breakpoints the
 * pure layoutMode classifier uses), so there is one menu tree and CSS decides
 * how it presents. */
.ottd-mb-burger {
  display: none; background: transparent; border: 1px solid var(--line-2);
  color: var(--ink); border-radius: 8px; cursor: pointer;
  font-size: 16px; line-height: 1; padding: 6px 10px; margin-left: 4px;
}
/* Tablet: icons only — the labels go, the menus stay. */
.ottd-menubar.mb-tablet .mb-head-lbl { display: none; }
.ottd-menubar.mb-tablet .ottd-mb-menu { padding: 6px 8px; }
/* Narrow: the menu heads move into a sheet behind the hamburger. */
.ottd-menubar.mb-collapsed .ottd-mb-burger { display: block; }
.ottd-menubar.mb-collapsed .ottd-mb-menu { display: none; }
.ottd-menubar.mb-collapsed.mb-sheet-open .ottd-mb-menu {
  display: flex; width: 100%;
}
.ottd-menubar.mb-collapsed.mb-sheet-open {
  flex-wrap: wrap; align-items: stretch;
}
.ottd-menubar.mb-collapsed .ottd-mb-ctl { margin-left: auto; }
/* The status bar drops its least-important segment first. */
@media (max-width: 1099px) { .ottd-status .fps { display: none; } }
@media (max-width: 699px) { .ottd-status .co { display: none; } }
/* Touch targets: a finger needs more than a 16px button. */
@media (pointer: coarse) {
  .ottd-btn { padding: 12px 16px; }
  .ottd-mb-btn { min-height: 38px; }
  .ottd-hint { right: 8px; left: 8px; width: auto; }
}

/* ================= NEWS TICKER + ONBOARDING (U7) ================= */
.ottd-ticker {
  position: absolute; left: 50%; transform: translateX(-50%); bottom: 40px; z-index: 26;
  display: flex; align-items: center; gap: 8px;
  max-width: 46vw; overflow: hidden; white-space: nowrap;
  padding: 4px 12px; border-radius: 999px;
  background: rgba(12,17,23,.9); border: 1px solid var(--line-2);
  font-family: var(--font-mono); font-size: 12px; color: var(--ink);
  pointer-events: none;
}
.ottd-ticker:empty, .ottd-ticker:has(.ottd-ticker-text:empty):not(:has(.ottd-ticker-reminder:not([style*="none"]))) {
  opacity: 0;
}
.ottd-ticker-text { display: inline-block; will-change: transform; }
.ottd-ticker-reminder { color: var(--amber); font-size: 10px; }

/* P4 (spec 64 §5): the tutorial outlines the control a step points at. */
.ottd-highlight {
  outline: 2px solid var(--accent, #4ade80);
  outline-offset: 2px;
  border-radius: 6px;
  animation: ottd-highlight-pulse 1.6s ease-in-out infinite;
}
@keyframes ottd-highlight-pulse {
  0%, 100% { outline-color: var(--accent, #4ade80); }
  50% { outline-color: rgba(74, 222, 128, .35); }
}

.ottd-hint {
  position: absolute; right: 16px; bottom: 48px; z-index: 27;
  width: 280px; padding: 12px 14px;
  background: var(--bg-1); border: 1px solid var(--line-2); border-left: 3px solid var(--go);
  border-radius: var(--r); box-shadow: var(--shadow);
  font-family: var(--font-sans); color: var(--ink);
}
.ottd-hint .hint-title {
  font-family: var(--font-display); font-weight: 600; font-size: 14px; margin-bottom: 4px;
}
.ottd-hint .hint-body { font-size: 12.5px; color: var(--ink-dim); line-height: 1.45; }
.ottd-hint .hint-row { display: flex; gap: 8px; margin-top: 10px; justify-content: flex-end; }
.ottd-hint .ottd-btn { padding: 4px 10px; font-size: 12px; }

/* boot / loading veil */
.ottd-veil {
  position: absolute; inset: 0; z-index: 90; display: grid; place-items: center;
  background: var(--bg-0); color: var(--ink); font-family: var(--font-mono);
  transition: opacity .4s; gap: 14px;
}
.ottd-veil .spin {
  width: 34px; height: 34px; border-radius: 50%;
  border: 3px solid var(--line-2); border-top-color: var(--go);
  animation: spin 1s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.ottd-veil .lbl { font-size: 12px; letter-spacing: 2px; text-transform: uppercase; color: var(--ink-dim); }

/* scrollbars */
.ottd-card::-webkit-scrollbar { width: 10px; }
.ottd-card::-webkit-scrollbar-thumb {
  background: var(--line-2); border-radius: 999px; border: 2px solid var(--bg-1);
}
`;

/** Inject the fonts link + the design-system stylesheet once. */
export function installTheme(): void {
  if (document.getElementById('ottd-theme')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = FONTS_HREF;
  document.head.appendChild(link);

  const style = document.createElement('style');
  style.id = 'ottd-theme';
  style.textContent = CSS;
  document.head.appendChild(style);
}
