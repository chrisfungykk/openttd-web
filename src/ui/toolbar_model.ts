/**
 * Main-toolbar model (R2, spec 101) — pure, DOM-free.
 *
 * Upstream's main toolbar is a flat strip of 30 icon buttons whose *positions*
 * are load-bearing: pause is always leftmost, the four vehicle lists are always
 * adjacent, the six build tools are always the same slots. A player who knows
 * OpenTTD knows where to click without reading. Our text menubar reached
 * everything and looked like a different game.
 *
 * This is the button order (`toolbar_widget.h:14`, arranged per
 * `toolbar_gui.cpp:1772-1803`), the per-button dropdown contents
 * (`toolbar_gui.cpp`, cited per entry), and nothing else — no DOM, no sim
 * imports, so the whole arrangement is a vitest oracle. `toolbar_main.ts`
 * renders it; every id resolves through the app's existing `CommandActions`.
 */

import { str } from './lang/strings'; // H4 (spec 78): every label through the table

/** Where a button sits in upstream's five visual groups (spec 101 §1). */
export type ToolbarGroup = 'control' | 'info' | 'vehicles' | 'view' | 'build' | 'meta';

export interface ToolbarMenuItem {
  /** Action id in `CommandActions`, or '' for a separator. */
  id: string;
  label: string;
  separator?: boolean;
}

export interface ToolbarButton {
  /** Upstream widget name, kept verbatim so the order is checkable by eye. */
  wid: string;
  /** Our stable button id (also the QA driver's handle). */
  id: string;
  /** Icon id resolved by `menubar_icons.ts`. */
  icon: string;
  /** Hover text. */
  tooltip: string;
  group: ToolbarGroup;
  /**
   * Action run on a plain click. Every button has one: upstream buttons that
   * only open a dropdown still have a proc, and a button that did nothing on
   * click would be a dead target.
   */
  action: string;
  /** Dropdown entries, when the button opens one. */
  menu?: ToolbarMenuItem[];
  /** Rendered as a pressed/active toggle rather than a momentary button. */
  toggle?: boolean;
}

const sep = (): ToolbarMenuItem => ({ id: '', label: '', separator: true });

/**
 * The strip, in upstream order. Do not reorder — `arrange_all[]`
 * (`toolbar_gui.cpp:1772`) is this sequence, and the point of the phase is that
 * it is this sequence.
 *
 * Deviations from upstream, all recorded in spec 101:
 *   - the per-company submenus collapse to the local company (§2), because we
 *     have one company until R6 brings the multiplayer company model;
 *   - developer-tools entries in the help menu are the ones we actually have;
 *   - `WID_TN_SWITCH_BAR` is absent — a browser strip scrolls instead of paging
 *     (§6).
 */
export function buildToolbarModel(): ToolbarButton[] {
  return [
    // ---- game control ----
    {
      wid: 'WID_TN_PAUSE', id: 'tn.pause', icon: 'pause', group: 'control',
      tooltip: str('STR_TOOLBAR_TOOLTIP_PAUSE'), action: 'game.pause', toggle: true,
    },
    {
      wid: 'WID_TN_FAST_FORWARD', id: 'tn.fastforward', icon: 'fastforward', group: 'control',
      tooltip: str('STR_TOOLBAR_TOOLTIP_FAST_FORWARD'), action: 'game.speed', toggle: true,
    },
    {
      // toolbar_gui.cpp:267-300 ToolbarOptionsClick. The station-name filter
      // sub-toggles are settings-tree rows for us, not toolbar entries.
      wid: 'WID_TN_SETTINGS', id: 'tn.settings', icon: 'settings', group: 'control',
      tooltip: str('STR_SETTINGS_MENU_GAME_OPTIONS'), action: 'win.settings',
      menu: [
        { id: 'win.settings', label: str('STR_SETTINGS_MENU_GAME_OPTIONS') },
        { id: 'win.newgrf', label: str('STR_SETTINGS_MENU_NEWGRF_SETTINGS') },
        { id: 'view.transparency', label: str('STR_TRANSPARENCY_OPTIONS') },
        sep(),
        { id: 'view.townNames', label: str('STR_SETTINGS_MENU_TOWN_NAMES_DISPLAYED') },
        { id: 'view.stationNames', label: str('STR_SETTINGS_MENU_STATION_NAMES_DISPLAYED') },
        { id: 'view.waypointNames', label: str('STR_SETTINGS_MENU_WAYPOINTS_DISPLAYED') },
        { id: 'view.signs', label: str('STR_SETTINGS_MENU_SIGNS_DISPLAYED') },
      ],
    },
    {
      // toolbar_gui.cpp:371-376 ToolbarSaveClick. "Quit"/"Exit" are a browser
      // tab close for us; `game.menu` is the equivalent (back to the landing
      // screen), and there is nothing below it to exit to.
      wid: 'WID_TN_SAVE', id: 'tn.save', icon: 'save', group: 'control',
      tooltip: str('STR_FILE_MENU_SAVE_GAME'), action: 'game.save',
      menu: [
        { id: 'game.save', label: str('STR_FILE_MENU_SAVE_GAME') },
        { id: 'game.slots', label: str('STR_FILE_MENU_LOAD_GAME') },
        sep(),
        { id: 'game.menu', label: str('STR_FILE_MENU_ABANDON_GAME') },
      ],
    },

    // ---- info windows ----
    {
      // toolbar_gui.cpp:431-440 ToolbarMapClick.
      wid: 'WID_TN_SMALL_MAP', id: 'tn.smallmap', icon: 'map', group: 'info',
      tooltip: str('STR_TOOLBAR_TOOLTIP_DISPLAY_MAP'), action: 'view.map',
      menu: [
        { id: 'view.map', label: str('STR_MAP_MENU_MAP_OF_WORLD') },
        { id: 'win.extraviewport', label: str('STR_MAP_MENU_EXTRA_VIEWPORT') },
        { id: 'view.linkgraph', label: str('STR_MAP_MENU_LINGRAPH_LEGEND') },
        { id: 'win.signs', label: str('STR_MAP_MENU_SIGN_LIST') },
      ],
    },
    {
      // toolbar_gui.cpp:481-491 ToolbarTownClick. Found-town/place-house are
      // editor-gated upstream too; ours live on the editor toolbar.
      wid: 'WID_TN_TOWNS', id: 'tn.towns', icon: 'towns', group: 'info',
      tooltip: str('STR_TOWN_MENU_TOWN_DIRECTORY'), action: 'win.towns',
      menu: [{ id: 'win.towns', label: str('STR_TOWN_MENU_TOWN_DIRECTORY') }],
    },
    {
      wid: 'WID_TN_SUBSIDIES', id: 'tn.subsidies', icon: 'subsidies', group: 'info',
      tooltip: str('STR_SUBSIDIES'), action: 'win.subsidies', // toolbar_gui.cpp:515-519
    },
    {
      wid: 'WID_TN_STATIONS', id: 'tn.stations', icon: 'stations', group: 'info',
      tooltip: str('STR_TOOLBAR_TOOLTIP_DISPLAY_LIST_OF_COMPANY_STATIONS'), action: 'win.stations', // :534
    },
    {
      wid: 'WID_TN_FINANCES', id: 'tn.finances', icon: 'finances', group: 'info',
      tooltip: str('STR_TOOLBAR_TOOLTIP_DISPLAY_COMPANY_FINANCES'), action: 'win.finances', // :554
    },
    {
      wid: 'WID_TN_COMPANIES', id: 'tn.companies', icon: 'company', group: 'info',
      tooltip: str('STR_COMPANY_MENU_COMPANY_INFORMATION'), action: 'win.company', // :574
      // toolbar_gui.cpp:167-176 — upstream's companies dropdown leads with the
      // client list and a spectate entry when networked, then the per-company
      // rows. R6 gives us the first of those for real.
      menu: [
        { id: 'win.clients', label: str('STR_NETWORK_COMPANY_LIST_CLIENT_LIST') },
        { id: 'win.lobby', label: str('STR_MP_LOBBY') },
        { id: 'win.chat', label: str('STR_MP_CHAT') },
        { id: 'win.company', label: str('STR_COMPANY_MENU_COMPANY_INFORMATION') },
        { id: 'win.companycolour', label: str('STR_COMPANY_MENU_COMPANY_COLOUR') },
        { id: 'win.companyface', label: str('STR_COMPANY_MENU_COMPANY_FACE') },
        { id: 'win.infrastructure', label: str('STR_COMPANY_MENU_INFRASTRUCTURE') },
        { id: 'win.buycompany', label: str('STR_COMPANY_MENU_BUY_COMPANY') },
      ],
    },
    {
      wid: 'WID_TN_STORY', id: 'tn.story', icon: 'news', group: 'info',
      tooltip: str('STR_TOOLBAR_TOOLTIP_DISPLAY_STORY_BOOK'), action: 'win.storybook', // :610
    },
    {
      wid: 'WID_TN_GOAL', id: 'tn.goal', icon: 'costats', group: 'info',
      tooltip: str('STR_GOALS'), action: 'win.goals', // :630
    },
    {
      // toolbar_gui.cpp:679-694 ToolbarGraphsClick — the six graph entries.
      wid: 'WID_TN_GRAPHS', id: 'tn.graphs', icon: 'graphs', group: 'info',
      tooltip: str('STR_TOOLBAR_TOOLTIP_DISPLAY_GRAPHS'), action: 'win.graphs',
      menu: [
        { id: 'win.graphs', label: str('STR_GRAPH_MENU_ALL_GRAPHS') },
        { id: 'win.paymentrates', label: str('STR_GRAPH_MENU_CARGO_PAYMENT_RATES') },
      ],
    },
    {
      // toolbar_gui.cpp:696-705 + AddDropDownLeagueTableOptions:664-677.
      wid: 'WID_TN_LEAGUE', id: 'tn.league', icon: 'costats', group: 'info',
      tooltip: str('STR_TOOLBAR_TOOLTIP_DISPLAY_COMPANY_LEAGUE'), action: 'win.league',
      // Upstream's third entry is the highscore table; that window is R8, and
      // listing an id nothing implements would trip the constructor's fail-loud
      // check at boot — which is the check working, so the row waits.
      menu: [
        { id: 'win.league', label: str('STR_GRAPH_MENU_COMPANY_LEAGUE_TABLE') },
        { id: 'win.costats', label: str('STR_GRAPH_MENU_DETAILED_PERFORMANCE_RATING') },
      ],
    },
    {
      // toolbar_gui.cpp:738-747 ToolbarIndustryClick.
      wid: 'WID_TN_INDUSTRIES', id: 'tn.industries', icon: 'industries', group: 'info',
      tooltip: str('STR_INDUSTRY_MENU_INDUSTRY_DIRECTORY'), action: 'win.industries',
      menu: [
        { id: 'win.industries', label: str('STR_INDUSTRY_MENU_INDUSTRY_DIRECTORY') },
        { id: 'win.cargochain', label: str('STR_INDUSTRY_MENU_INDUSTRY_CHAIN') },
        { id: 'tool.fundIndustry', label: str('STR_FUND_NEW_INDUSTRY') },
      ],
    },

    // ---- per-type vehicle lists (toolbar_gui.cpp:767-854) ----
    {
      wid: 'WID_TN_TRAINS', id: 'tn.trains', icon: 'fleet', group: 'vehicles',
      tooltip: str('STR_TOOLBAR_TOOLTIP_DISPLAY_LIST_OF_COMPANY_TRAINS'), action: 'win.trains',
    },
    {
      wid: 'WID_TN_ROADVEHS', id: 'tn.roadvehs', icon: 'road', group: 'vehicles',
      tooltip: str('STR_TOOLBAR_TOOLTIP_DISPLAY_LIST_OF_COMPANY_ROAD_VEHICLES'), action: 'win.roadvehs',
    },
    {
      wid: 'WID_TN_SHIPS', id: 'tn.ships', icon: 'water', group: 'vehicles',
      tooltip: str('STR_TOOLBAR_TOOLTIP_DISPLAY_LIST_OF_COMPANY_SHIPS'), action: 'win.ships',
    },
    {
      wid: 'WID_TN_AIRCRAFT', id: 'tn.aircraft', icon: 'air', group: 'vehicles',
      tooltip: str('STR_TOOLBAR_TOOLTIP_DISPLAY_LIST_OF_COMPANY_AIRCRAFT'), action: 'win.aircraft',
    },

    // ---- view (toolbar_gui.cpp:858-874, direct, no dropdown) ----
    {
      wid: 'WID_TN_ZOOM_IN', id: 'tn.zoomin', icon: 'zoomIn', group: 'view',
      tooltip: str('STR_TOOLBAR_TOOLTIP_ZOOM_THE_VIEW_IN'), action: 'view.zoomIn',
    },
    {
      wid: 'WID_TN_ZOOM_OUT', id: 'tn.zoomout', icon: 'zoomOut', group: 'view',
      tooltip: str('STR_TOOLBAR_TOOLTIP_ZOOM_THE_VIEW_OUT'), action: 'view.zoomOut',
    },

    // ---- build tools ----
    {
      // toolbar_gui.cpp:878-895 — upstream's dropdown is the railtype list.
      wid: 'WID_TN_RAILS', id: 'tn.rail', icon: 'rail', group: 'build',
      tooltip: str('STR_RAIL_MENU_RAILWAY_CONSTRUCTION'), action: 'build.rail',
      menu: [
        { id: 'build.rail', label: str('STR_RAIL_MENU_RAILWAY_CONSTRUCTION') },
        { id: 'tool.convertRailElec', label: str('STR_RAIL_MENU_CONVERT_ELRAIL') },
        { id: 'tool.convertRailMono', label: str('STR_RAIL_MENU_CONVERT_MONORAIL') },
        { id: 'tool.convertRailMaglev', label: str('STR_RAIL_MENU_CONVERT_MAGLEV') },
      ],
    },
    {
      wid: 'WID_TN_ROADS', id: 'tn.road', icon: 'road', group: 'build',
      tooltip: str('STR_ROAD_MENU_ROAD_CONSTRUCTION'), action: 'build.road', // :899
      menu: [
        { id: 'build.road', label: str('STR_ROAD_MENU_ROAD_CONSTRUCTION') },
        { id: 'tool.convertRoad', label: str('STR_ROAD_MENU_CONVERT_ROAD') },
      ],
    },
    {
      // toolbar_gui.cpp:920-937 — a separate button upstream, same toolbar
      // window with the tram tool pre-selected for us.
      wid: 'WID_TN_TRAMS', id: 'tn.tram', icon: 'tram', group: 'build',
      tooltip: str('STR_TOOLBAR_TOOLTIP_BUILD_TRAMWAYS'), action: 'build.tram',
    },
    {
      wid: 'WID_TN_WATER', id: 'tn.water', icon: 'water', group: 'build',
      tooltip: str('STR_TOOLBAR_TOOLTIP_BUILD_SHIP_DOCKS'), action: 'build.water', // :941
    },
    {
      wid: 'WID_TN_AIR', id: 'tn.air', icon: 'air', group: 'build',
      tooltip: str('STR_TOOLBAR_TOOLTIP_BUILD_AIRPORTS'), action: 'build.air', // :962
    },
    {
      // toolbar_gui.cpp:983-1007 ToolbarForestClick.
      wid: 'WID_TN_LANDSCAPE', id: 'tn.landscape', icon: 'land', group: 'build',
      tooltip: str('STR_LANDSCAPING'), action: 'build.land',
      menu: [
        { id: 'build.land', label: str('STR_LANDSCAPING') },
        { id: 'tool.tree', label: str('STR_LANDSCAPING_MENU_PLANT_TREES') },
        { id: 'tool.sign', label: str('STR_LANDSCAPING_MENU_PLACE_SIGN') },
        sep(),
        { id: 'build.editor', label: str('STR_LANDSCAPING_MENU_SCENARIO_EDITOR') },
      ],
    },

    // ---- meta ----
    {
      wid: 'WID_TN_MUSIC_SOUND', id: 'tn.music', icon: 'music', group: 'meta',
      tooltip: str('STR_TOOLBAR_TOOLTIP_SHOW_SOUND_MUSIC_WINDOW'), action: 'win.music', // :1011
    },
    {
      // toolbar_gui.cpp:1030-1034 ToolbarNewspaperClick.
      wid: 'WID_TN_MESSAGES', id: 'tn.messages', icon: 'news', group: 'meta',
      tooltip: str('STR_TOOLBAR_TOOLTIP_SHOW_LAST_MESSAGE_OR_NEWS'), action: 'win.news',
      menu: [
        { id: 'win.news', label: str('STR_MESSAGE_HISTORY') },
        { id: 'win.newssettings', label: str('STR_NEWS_MENU_MESSAGE_OPTIONS') },
      ],
    },
    {
      // toolbar_gui.cpp:1065-1079 ToolbarHelpClick. The developer-tools tail is
      // ours: sprite inspector and hotkeys exist, bounding boxes do not.
      wid: 'WID_TN_HELP', id: 'tn.help', icon: 'help', group: 'meta',
      tooltip: str('STR_ABOUT_MENU_HELP'), action: 'win.help',
      menu: [
        { id: 'win.landinfo', label: str('STR_ABOUT_MENU_LAND_BLOCK_INFO') },
        { id: 'win.help', label: str('STR_ABOUT_MENU_HELP') },
        sep(),
        { id: 'win.console', label: str('STR_ABOUT_MENU_TOGGLE_CONSOLE') },
        { id: 'view.perf', label: str('STR_ABOUT_MENU_SHOW_FRAMERATE') },
        { id: 'win.hotkeys', label: str('STR_HOTKEYS') },
        { id: 'win.spriteinspect', label: str('STR_ABOUT_MENU_SPRITE_ALIGNER') },
      ],
    },
  ];
}

/** Every action id the strip can dispatch — buttons and menu entries. */
export function toolbarActionIds(model: ToolbarButton[]): string[] {
  const out: string[] = [];
  for (const b of model) {
    out.push(b.action);
    for (const m of b.menu ?? []) if (!m.separator) out.push(m.id);
  }
  return [...new Set(out)];
}

/**
 * Indices at which a visual gap is drawn — where the group changes (spec 101
 * §1). Upstream has no gaps; ours are margin-only and move no button relative
 * to its neighbours.
 */
export function groupBoundaries(model: ToolbarButton[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < model.length; i++) {
    if (model[i]!.group !== model[i - 1]!.group) out.push(i);
  }
  return out;
}
