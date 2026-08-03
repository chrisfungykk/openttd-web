/**
 * H4 (Roadmap v5, spec 78): the string table and the `str()` entry point.
 *
 * Every player-visible string in the tree is currently a TypeScript literal at
 * its use site — an intentional substitution recorded in ROADMAP, and the last
 * structural UI gap. This is the framework that closes it: ids resolve through
 * a pack, a pack can be swapped at runtime, and a missing id degrades visibly
 * rather than silently.
 *
 * The migration itself is incremental by design. `STRINGS` below is the English
 * pack in source form — the same `STR_IDENT: text` pairs upstream's
 * `english.txt` carries, for the ids we have migrated so far. A call site that
 * has not been migrated still holds its literal and is no worse off than
 * before; `MIGRATION.md`-style tracking lives in PROGRESS.
 *
 * Upstream: `src/strings.cpp` (resolution + formatting), `src/lang/english.txt`
 * (the id namespace we mirror). Pinned at 15.3 `14ec60f2`.
 */

import { parseLangPack, emptyPack, type LangPack } from './pack';
import { formatString, contextOf, type StringParam, type FormatContext } from './format';

/**
 * The built-in English strings, keyed by upstream's own ids where one exists.
 *
 * Ids follow upstream naming (`STR_<WINDOW>_<WIDGET>`) so a migrated string can
 * be checked against `english.txt` by name. Where we have a window upstream
 * does not, the id is ours but follows the same shape.
 */
export const ENGLISH_STRINGS: Record<string, string> = {
  // ---- generic ----
  STR_NULL: '',
  STR_EMPTY: '',
  STR_BUTTON_OK: 'OK',
  STR_BUTTON_CANCEL: 'Cancel',
  STR_BUTTON_DEFAULT: 'Default',
  STR_BUTTON_RENAME: 'Rename',
  STR_BUTTON_DELETE: 'Delete',


  // ---- R2 (spec 101): the main icon toolbar. Ids follow upstream's own
  // menu-string names (`toolbar_gui.cpp`) so a row can be checked against
  // english.txt by name. Texts already in the table are reused rather than
  // re-added: one id per string, or a translator does the job twice. ----
  STR_ABOUT_MENU_HELP: 'Help',
  STR_ABOUT_MENU_LAND_BLOCK_INFO: 'Land area information',
  STR_ABOUT_MENU_SHOW_FRAMERATE: 'Show framerate',
  STR_ABOUT_MENU_SPRITE_ALIGNER: 'Sprite inspector',
  STR_ABOUT_MENU_TOGGLE_CONSOLE: 'Toggle console',
  STR_COMPANY_MENU_BUY_COMPANY: 'Buy company',
  STR_COMPANY_MENU_COMPANY_COLOUR: 'Company colour',
  STR_COMPANY_MENU_COMPANY_FACE: 'Company face',
  STR_COMPANY_MENU_COMPANY_INFORMATION: 'Company information',
  STR_COMPANY_MENU_INFRASTRUCTURE: 'Infrastructure',
  STR_FILE_MENU_ABANDON_GAME: 'Abandon game',
  STR_FILE_MENU_LOAD_GAME: 'Load game',
  STR_FILE_MENU_SAVE_GAME: 'Save game',
  STR_GRAPH_MENU_ALL_GRAPHS: 'All graphs',
  STR_GRAPH_MENU_CARGO_PAYMENT_RATES: 'Cargo payment rates',
  STR_GRAPH_MENU_COMPANY_LEAGUE_TABLE: 'Company league table',
  STR_GRAPH_MENU_DETAILED_PERFORMANCE_RATING: 'Detailed performance rating',
  STR_INDUSTRY_MENU_INDUSTRY_CHAIN: 'Industry chains',
  STR_INDUSTRY_MENU_INDUSTRY_DIRECTORY: 'Industry directory',
  STR_LANDSCAPING_MENU_PLACE_SIGN: 'Place sign',
  STR_LANDSCAPING_MENU_PLANT_TREES: 'Plant trees',
  STR_LANDSCAPING_MENU_SCENARIO_EDITOR: 'Scenario editor',
  STR_MAP_MENU_EXTRA_VIEWPORT: 'Extra viewport',
  STR_MAP_MENU_LINGRAPH_LEGEND: 'Cargo flow legend',
  STR_MAP_MENU_MAP_OF_WORLD: 'Map of world',
  STR_MAP_MENU_SIGN_LIST: 'Sign list',
  STR_NEWS_MENU_MESSAGE_OPTIONS: 'Message options',
  STR_RAIL_MENU_CONVERT_ELRAIL: 'Convert to electrified rail',
  STR_RAIL_MENU_CONVERT_MAGLEV: 'Convert to maglev',
  STR_RAIL_MENU_CONVERT_MONORAIL: 'Convert to monorail',
  STR_RAIL_MENU_RAILWAY_CONSTRUCTION: 'Railway construction',
  STR_ROAD_MENU_CONVERT_ROAD: 'Convert road type',
  STR_ROAD_MENU_ROAD_CONSTRUCTION: 'Road construction',
  STR_SETTINGS_MENU_GAME_OPTIONS: 'Game options',
  STR_SETTINGS_MENU_NEWGRF_SETTINGS: 'NewGRF settings',
  STR_SETTINGS_MENU_SIGNS_DISPLAYED: 'Signs displayed',
  STR_SETTINGS_MENU_STATION_NAMES_DISPLAYED: 'Station names displayed',
  STR_SETTINGS_MENU_TOWN_NAMES_DISPLAYED: 'Town names displayed',
  STR_SETTINGS_MENU_WAYPOINTS_DISPLAYED: 'Waypoints displayed',
  STR_TOOLBAR_TOOLTIP_BUILD_AIRPORTS: 'Airport construction',
  STR_TOOLBAR_TOOLTIP_BUILD_SHIP_DOCKS: 'Waterways construction',
  STR_TOOLBAR_TOOLTIP_BUILD_TRAMWAYS: 'Tramway construction',
  STR_TOOLBAR_TOOLTIP_DISPLAY_COMPANY_FINANCES: 'Company finances',
  STR_TOOLBAR_TOOLTIP_DISPLAY_COMPANY_LEAGUE: 'League table',
  STR_TOOLBAR_TOOLTIP_DISPLAY_GRAPHS: 'Graphs',
  STR_TOOLBAR_TOOLTIP_DISPLAY_LIST_OF_COMPANY_AIRCRAFT: 'Aircraft list',
  STR_TOOLBAR_TOOLTIP_DISPLAY_LIST_OF_COMPANY_ROAD_VEHICLES: 'Road vehicle list',
  STR_TOOLBAR_TOOLTIP_DISPLAY_LIST_OF_COMPANY_SHIPS: 'Ship list',
  STR_TOOLBAR_TOOLTIP_DISPLAY_LIST_OF_COMPANY_STATIONS: 'Station list',
  STR_TOOLBAR_TOOLTIP_DISPLAY_LIST_OF_COMPANY_TRAINS: 'Train list',
  STR_TOOLBAR_TOOLTIP_DISPLAY_MAP: 'Map of the world',
  STR_TOOLBAR_TOOLTIP_DISPLAY_STORY_BOOK: 'Story book',
  STR_TOOLBAR_TOOLTIP_FAST_FORWARD: 'Fast forward — cycle game speed',
  STR_TOOLBAR_TOOLTIP_PAUSE: 'Pause / resume  (Space)',
  STR_TOOLBAR_TOOLTIP_SHOW_LAST_MESSAGE_OR_NEWS: 'Messages',
  STR_TOOLBAR_TOOLTIP_SHOW_SOUND_MUSIC_WINDOW: 'Sound / music',
  STR_TOOLBAR_TOOLTIP_ZOOM_THE_VIEW_IN: 'Zoom in',
  STR_TOOLBAR_TOOLTIP_ZOOM_THE_VIEW_OUT: 'Zoom out',
  STR_TOWN_MENU_TOWN_DIRECTORY: 'Town directory',

  // ---- R6 (spec 104): the multiplayer windows. ----
  STR_MP_LOBBY: 'Multiplayer',
  STR_MP_PLAYER_NAME: 'Your name',
  STR_MP_SERVER_ADDRESS: 'Server address',
  STR_MP_CONNECT: 'Connect',
  STR_MP_DISCONNECT: 'Disconnect',
  STR_MP_RECENT_SERVERS: 'Recently played',
  STR_MP_NO_SERVERS: '(no servers yet)',
  STR_MP_CHAT: 'Chat',
  STR_MP_SEND: 'Send',
  STR_MP_NO_MESSAGES: '(no messages)',
  STR_MP_CLIENT_LIST: 'Clients',
  STR_NETWORK_COMPANY_LIST_CLIENT_LIST: 'Client list',
  STR_MP_KICK: 'Kick',
  STR_MP_BAN: 'Ban',

  // ---- units + money ----
  // The currency symbol is part of the string, as upstream's is: a pack for a
  // language that puts it after the amount can say so.
  STR_CURRENCY: '£{COMMA}',
  STR_UNITS_VELOCITY: '{COMMA} km/h',
  STR_UNITS_WEIGHT: '{COMMA} t',
  STR_UNITS_POWER: '{COMMA} hp',

  // ---- date ----
  STR_MONTH_JAN: 'Jan',
  STR_MONTH_FEB: 'Feb',
  STR_MONTH_MAR: 'Mar',
  STR_MONTH_APR: 'Apr',
  STR_MONTH_MAY: 'May',
  STR_MONTH_JUN: 'Jun',
  STR_MONTH_JUL: 'Jul',
  STR_MONTH_AUG: 'Aug',
  STR_MONTH_SEP: 'Sep',
  STR_MONTH_OCT: 'Oct',
  STR_MONTH_NOV: 'Nov',
  STR_MONTH_DEC: 'Dec',
  STR_DATE_MONTH_YEAR: '{STRING} {NUM}',

  // ---- town directory (UI3) ----
  STR_TOWN_DIRECTORY_CAPTION: 'Town Directory',
  STR_TOWN_DIRECTORY_ROW: '{STRING}: pop {COMMA} · {COMMA} {P house houses} · {STRING}',
  STR_TOWN_GROWING: 'growing',
  STR_TOWN_STABLE: 'stable',
  STR_TOWN_VIEW_POPULATION: 'Population: {COMMA} · {COMMA} {P house houses}',
  STR_TOWN_VIEW_LOCAL_AUTHORITY: 'Local rating: {NUM}',

  // ---- station list / view (UI3) ----
  STR_STATION_LIST_CAPTION: 'Stations',
  STR_STATION_VIEW_CAPTION: 'Station #{NUM}',
  STR_STATION_VIEW_WAITING: '{STRING}: {COMMA} waiting · rating {NUM}%',
  STR_STATION_LIST_ROW: 'Station #{NUM}: {COMMA} waiting',
  STR_STATION_CATCHMENT: 'Catchment',

  // ---- vehicles (U4/pD2) ----
  STR_VEHICLE_LIST_CAPTION: 'Vehicles',
  STR_VEHICLE_NAME_TRAIN: 'Train #{NUM}',
  STR_VEHICLE_NAME_ROAD: 'Road Vehicle #{NUM}',
  STR_VEHICLE_NAME_SHIP: 'Ship #{NUM}',
  STR_VEHICLE_NAME_AIRCRAFT: 'Aircraft #{NUM}',
  STR_VEHICLE_STATUS_RUNNING: 'Running',
  STR_VEHICLE_STATUS_IN_DEPOT: 'In depot',
  STR_VEHICLE_STATUS_CRASHED: 'Crashed',
  STR_VEHICLE_STATUS_BROKEN_DOWN: 'Broken down',
  STR_VEHICLE_STATUS_STOPPED: 'Stopped',
  STR_VEHICLE_DETAILS_CAPTION: 'Vehicle Details',
  STR_VEHICLE_ORDERS: 'Orders',
  STR_VEHICLE_START_STOP: 'Start/Stop',
  STR_VEHICLE_SEND_TO_DEPOT: 'Depot',
  STR_VEHICLE_CLONE: 'Clone',
  STR_VEHICLE_PROFIT_THIS_YEAR: 'Profit this year: {STRING}',
  STR_VEHICLE_PROFIT_LAST_YEAR: 'Profit last year: {STRING}',
  STR_VEHICLE_RELIABILITY: 'Reliability: {NUM}% · {COMMA} {P breakdown breakdowns} since service',

  // ---- errors (the ones a player actually meets) ----
  STR_ERROR_CAN_T_BUILD: 'Can\'t build here',
  STR_ERROR_NOT_ENOUGH_CASH: 'Not enough cash — you need {STRING}',
  STR_ERROR_NO_VEHICLE_TO_VIEW: 'No vehicle to view',
  STR_ERROR_NO_VEHICLE_TO_TIMETABLE: 'No vehicle to timetable',
  STR_ERROR_BUILD_DEPOT_FIRST: 'Build a rail depot first',
  STR_ERROR_SAVE_SLOT_FAILED: 'Could not write the save slot',

  // ---- saved games (H3) ----
  STR_SAVELOAD_CAPTION: 'Saved Games',
  STR_SAVELOAD_SAVE_NOW: 'Save now',
  STR_SAVELOAD_NONE_YET: '(no saved games yet)',
  STR_SAVELOAD_AUTOSAVE_OFF: 'Autosave: off',
  STR_SAVELOAD_AUTOSAVE_EVERY: 'Autosave: {COMMA} min',
  STR_SAVELOAD_AGE_NOW: 'just now',
  STR_SAVELOAD_AGE_MINUTES: '{COMMA} {P minute minutes} ago',
  STR_SAVELOAD_AGE_HOURS: '{COMMA} {P hour hours} ago',
  STR_SAVELOAD_AGE_DAYS: '{COMMA} {P day days} ago',

  // ---- industry / cargo (UI3) ----
  STR_INDUSTRY_VIEW_CAPTION: 'Industry',
  STR_INDUSTRY_VIEW_PRODUCTION: 'Produces {COMMA} {STRING} per month',
  STR_INDUSTRY_VIEW_ACCEPTS: 'Accepts: {STRING}',
  STR_CARGO_CHAIN_CAPTION: 'Cargo Chain',

  // ---- news (U7) ----
  STR_NEWS_HISTORY_CAPTION: 'Message History',
  STR_NEWS_REPORTED: 'Reported {STRING} {NUM}.',

  // ---- Q7: the migration sweep (spec 98). Generated by
  // `tools/loc-migrate.mjs --apply-all` — one id per distinct string,
  // reusing an existing id wherever the text already had one. ----
  STR_PRODUCERS: 'Producers',
  STR_CUSTOMERS: 'Customers',
  STR_LAY_SOME_TRACK: 'Lay some track',
  STR_ADD_A_STATION_AT_EACH_END: 'Add a station at each end',
  STR_BUILD_A_DEPOT: 'Build a depot',
  STR_BUY_A_TRAIN: 'Buy a train',
  STR_GIVE_IT_ORDERS: 'Give it orders',
  STR_WATCH_THE_MONEY: 'Watch the money',
  STR_BLOCK_SIGNAL: 'Block signal',
  STR_PRESIGNAL_BLOCK_ENTRY: 'Pre-signal block entry',
  STR_PRESIGNAL_BLOCK_EXIT: 'Pre-signal block exit',
  STR_PRESIGNAL_INTERBLOCK: 'Pre-signal inter-block',
  STR_PATH_SIGNAL: 'Path signal',
  STR_CLOSE_WINDOW: 'Close window',
  STR_DEFAULT_SIZE: 'Default size',
  STR_RESIZE_WINDOW: 'Resize window',
  STR_PIXEL_WIDGET_ENGINE: 'Pixel widget engine',
  STR_LAYOUT_BEVEL_CLICK: 'layout · bevel · click',
  STR_CLOSE: 'Close',
  STR_WIDGET_DEMO: 'Widget Demo',
  STR_ERROR: 'Error',
  // R7 (spec 106): gameplay-window additions.
  STR_ERROR_LOCATE: 'Show me',
  STR_BUTTON_SELL_CHAIN: 'Sell chain',
  STR_STATION_VIEW_ACCEPTS: 'Accepts',
  STR_STATION_VIEW_RATINGS: 'Ratings',
  STR_MANAGE_LIST: 'Manage list',
  STR_SEND_FOR_SERVICING: 'Send for servicing',
  STR_SEND_TO_DEPOT: 'Send to depot',
  STR_SHARED_ORDERS: 'Shared orders',
  STR_LOCAL_AUTHORITY_ZONE: 'Local authority',
  STR_BUTTON_LOCATION: 'Location',
  STR_WAYPOINT_VIEW_CAPTION: 'Waypoint',
  STR_GRAPH_TOWN_CARGO_CAPTION: 'Town cargo supplied',
  STR_GRAPH_INDUSTRY_PRODUCTION_CAPTION: 'Industry production',
  STR_SELECT_BRIDGE: 'Select Bridge',
  STR_SORT_BY: 'Sort by',
  STR_CLICK_A_BRIDGE_TYPE_TO_BUILD: 'Click a bridge type to build it',
  STR_DEPOT_ORIENTATION: 'Depot orientation',
  STR_FUND_NEW_INDUSTRY: 'Fund new industry',
  STR_FUND_NEW_INDUSTRY_2: 'Fund New Industry',
  STR_CHOOSE_AN_INDUSTRY_TO_FUND: 'Choose an industry to fund',
  STR_PAY_THE_CONSTRUCTION_COST_AND_PLACE: 'Pay the construction cost and place the industry',
  STR_TOWN_SIZE: 'Town size',
  STR_ROAD_LAYOUT: 'Road layout',
  STR_FOUND_TOWN: 'Found Town',
  STR_FOUND_A_CITY_GROWS_FASTER_AND: 'Found a city — grows faster and starts larger',
  STR_SEMAPHORE_SIGNALS: 'Semaphore signals',
  STR_ELECTRIC_SIGNALS: 'Electric signals',
  STR_DRAGSIGNAL_SPACING: 'Drag-signal spacing',
  STR_SIGNAL_SELECTION: 'Signal Selection',
  STR_PLACE_DRAGBUILT_SIGNALS_CLOSER_TOGETHER: 'Place drag-built signals closer together',
  STR_PLACE_DRAGBUILT_SIGNALS_FURTHER_APART: 'Place drag-built signals further apart',
  STR_MODIFY_EXISTING_SIGNALS_TO_THE_SELECTED: 'Modify existing signals to the selected type instead of building new ones',
  STR_DIRECTION: 'Direction',
  STR_NUMBER_OF_PLATFORMS: 'Number of platforms',
  STR_PLATFORM_LENGTH: 'Platform length',
  STR_COVERAGE_AREA_HIGHLIGHT: 'Coverage area highlight',
  STR_RAIL_STATION_SELECTION: 'Rail Station Selection',
  STR_PLATFORMS_RUN_ALONG_THE_X_AXIS: 'Platforms run along the X axis',
  STR_PLATFORMS_RUN_ALONG_THE_Y_AXIS: 'Platforms run along the Y axis',
  STR_SIZE_THE_STATION_BY_DRAGGING_INSTEAD: 'Size the station by dragging instead of the buttons',
  STR_SHOW_THE_CATCHMENT_AREA_THE_STATION: 'Show the catchment area the station would cover',
  STR_TREE_TYPE: 'Tree type',
  STR_PLANTING_MODE: 'Planting mode',
  STR_TREE_PLANTING: 'Tree Planting',
  STR_PLANT_A_RANDOM_TREE_TYPE: 'Plant a random tree type',
  STR_SCATTER_TREES_ACROSS_THE_WHOLE_MAP: 'Scatter trees across the whole map',
  STR_AIRPORT_TYPE: 'Airport type',
  STR_HANGAR_LIST: 'Hangar list',
  STR_AIRPORTS: 'Airports',
  STR_SCENARIO_EDITOR: 'Scenario Editor',
  STR_LANDSCAPING: 'Landscaping',
  STR_FUND_A_NEW_INDUSTRY: 'Fund a new industry',
  STR_FOUND_A_NEW_TOWN: 'Found a new town',
  STR_TRACK_PIECES: 'Track pieces',
  STR_SIGNALS: 'Signals',
  STR_STATION: 'Station',
  STR_RAIL_CONSTRUCTION: 'Rail Construction',
  STR_DEPOT_ORIENTATION_PICKER: 'Depot orientation picker',
  STR_BRIDGE_TYPE_LIST: 'Bridge type list',
  STR_BAY_STOPS: 'Bay stops',
  STR_DRIVETHROUGH: 'Drive-through',
  STR_ONEWAY: 'One-way',
  // R2 (spec 101 §5.2): the road-type convert row.
  STR_CONVERT: 'Convert',
  STR_ROAD_CONSTRUCTION: 'Road Construction',
  STR_TRANSPARENCY_OPTIONS: 'Transparency options',
  STR_WATER: 'Water',
  STR_WATER_CONSTRUCTION: 'Water Construction',
  STR_MESSAGE_HISTORY: 'Message history',
  STR_SUBSIDIES: 'Subsidies',
  STR_COMPANY: 'Company',
  STR_BUILD_HQ: 'Build HQ',
  STR_COMPANY_NAME: 'Company name',
  STR_PRESIDENT: 'President',
  STR_SETTINGS: 'Settings',
  STR_HOTKEYS: 'Hotkeys',
  STR_BUILD: 'Build',
  STR_HIDE: 'Hide',
  STR_SORT_THE_ENGINE_LIST_BY: 'Sort the engine list by',
  STR_SHOW_ONLY_ENGINES_CARRYING_THIS_CARGO: 'Show only engines carrying this cargo',
  STR_INCLUDE_ENGINES_YOU_HAVE_HIDDEN: 'Include engines you have hidden',
  STR_CLICK_AN_ENGINE_TO_SEE_ITS: 'Click an engine to see its specification',
  STR_BUY_THE_SELECTED_ENGINE: 'Buy the selected engine',
  STR_HIDE_THE_SELECTED_ENGINE_FROM_THIS: 'Hide the selected engine from this list',
  STR_NO: 'No',
  STR_YES: 'Yes',
  STR_BUY_THIS_COMPANY: 'Buy this company',
  STR_DECLINE_THE_OFFER: 'Decline the offer',
  STR_INDUSTRY_CHAINS: 'Industry Chains',
  STR_CENTRE_THE_CHAIN_ON_AN_INDUSTRY: 'Centre the chain on an industry',
  STR_CENTRE_THE_CHAIN_ON_A_CARGO: 'Centre the chain on a cargo',
  STR_SCHEME: 'Scheme',
  STR_PRIMARY: 'Primary',
  STR_SECONDARY: 'Secondary',
  STR_COMPANY_COLOUR: 'Company Colour',
  STR_RANDOM: 'Random',
  STR_ACCEPT: 'Accept',
  STR_COMPANY_MANAGER_FACE: 'Company Manager Face',
  STR_PREVIOUS_FACE_STYLE: 'Previous face style',
  STR_NEXT_FACE_STYLE: 'Next face style',
  STR_COMPANY_LEAGUE: 'Company League',
  STR_CONSOLE: 'Console',
  STR_MAIN_HERE: 'Main → here',
  STR_HERE_MAIN: 'Here → main',
  STR_CLICK_TO_SCROLL_THIS_VIEW: 'Click to scroll this view',
  STR_ZOOM_THIS_VIEW_IN: 'Zoom this view in',
  STR_ZOOM_THIS_VIEW_OUT: 'Zoom this view out',
  STR_MOVE_THE_MAIN_VIEW_TO_THIS: 'Move the main view to this view',
  STR_MOVE_THIS_VIEW_TO_THE_MAIN: 'Move this view to the main view',
  STR_GOAL: 'Goal',
  STR_PROGRESS: 'Progress',
  STR_NO_GOALS: 'No goals',
  STR_GOALS: 'Goals',
  STR_HANGARS: 'Hangars',
  STR_UNBIND: 'Unbind',
  STR_RESET_ALL_DEFAULTS: 'Reset all defaults',
  STR_REMOVE_THE_SELECTED_COMMANDS_BINDING: 'Remove the selected command’s binding',
  STR_RESTORE_EVERY_HOTKEY_TO_ITS_DEFAULT: 'Restore every hotkey to its default',
  STR_LAND_AREA_INFORMATION: 'Land Area Information',
  STR_LAND_INFO: 'Land Info',
  STR_LEAGUE_TABLE: 'League Table',
  STR_PREVIOUS_TABLE: 'Previous table',
  STR_NEXT_TABLE: 'Next table',
  STR_MUSIC_PLAYER: 'Music Player',
  STR_PREVIOUS_TRACK: 'Previous track',
  STR_PLAY: 'Play',
  STR_STOP: 'Stop',
  STR_NEXT_TRACK: 'Next track',
  STR_SHUFFLE_THE_CURRENT_PLAYLIST: 'Shuffle the current playlist',
  STR_MUSIC_VOLUME: 'Music volume',
  STR_NEWGRF: 'NewGRF',
  STR_GRF_ID: 'GRF ID',
  STR_STATUS: 'Status',
  STR_NO_NEWGRFS_LOADED: 'No NewGRFs loaded',
  STR_ADD_FILE: 'Add file…',
  STR_APPLY: 'Apply',
  STR_PARAMETERS: 'Parameters',
  STR_NEWGRF_SETTINGS: 'NewGRF Settings',
  STR_LOAD_A_GRF_FILE_FROM_YOUR: 'Load a .grf file from your computer',
  STR_REAPPLY_THE_WHOLE_LIST_TO_THE: 'Re-apply the whole list to the running game',
  STR_LOCATE: 'Locate',
  STR_DISMISS: 'Dismiss',
  STR_CENTRE_THE_VIEW_ON_WHAT_THIS: 'Centre the view on what this is about',
  STR_DISMISS_THIS_MESSAGE: 'Dismiss this message',
  STR_MESSAGE_DISPLAY: 'Message display',
  STR_MESSAGE_OPTIONS: 'Message Options',
  STR_OFF_STATUSBAR_TICKER_FULL_NEWSPAPER: 'Off · status-bar ticker · full newspaper',
  STR_FULL: 'Full',
  STR_NOLOAD: 'NoLoad',
  STR_NOUNLD: 'NoUnld',
  STR_XFER: 'Xfer',
  STR_MOVE_SIGN: 'Move sign',
  STR_SHOW_ONLY_SETTINGS_IN_THIS_CATEGORY: 'Show only settings in this category',
  STR_CLICK_THEN_TYPE_TO_FILTER_BY: 'Click, then type to filter by name or description',
  STR_CLEAR_THE_SEARCH: 'Clear the search',
  STR_CLICK_A_PAGE_TO_FOLD_IT: 'Click a page to fold it, a setting to change it',
  STR_SIGNS: 'Signs',
  STR_SIGN_LIST: 'Sign List',
  STR_SHOW_ALL: 'Show all',
  STR_HIDE_ALL: 'Hide all',
  STR_MAP: 'Map',
  STR_SELECT_THE_SMALLMAP_VIEW_MODE: 'Select the smallmap view mode',
  STR_CLICK_OR_DRAG_TO_CENTRE_THE: 'Click or drag to centre the main view',
  STR_CLICK_A_ROW_TO_HIDE_IT: 'Click a row to hide it · ctrl-click to isolate it',
  STR_STORY_BOOK: 'Story Book',
  STR_PREVIOUS_PAGE: 'Previous page',
  STR_NEXT_PAGE: 'Next page',
  STR_TIMETABLE: 'Timetable',
  STR_SCHEDULED: 'Scheduled',
  STR_NO_ORDERS: 'No orders',
  STR_RESET_LATENESS: 'Reset lateness',
  STR_START_DATE: 'Start date',
  STR_ADD_A_SECOND_TO_THE_SELECTED: 'Add a second to the selected leg',
  STR_CLEAR_THE_SELECTED_LEGS_TIME: 'Clear the selected leg’s time',
  STR_FILL_THE_TIMETABLE_FROM_THE_TIMES: 'Fill the timetable from the times the vehicle takes',
  STR_DECLARE_THIS_VEHICLE_ON_TIME: 'Declare this vehicle on time',
  STR_LOCAL_AUTHORITY: 'Local Authority',
  STR_KEEP_THE_MAIN_VIEW_CENTRED_ON: 'Keep the main view centred on this vehicle',
  STR_RENAME_STATION: 'Rename station',
  STR_RENAME_WAYPOINT: 'Rename waypoint',
  STR_RENAME_TOWN: 'Rename town',
  STR_RENAME_DEPOT: 'Rename depot',
  STR_RENAME_ENGINE_TYPE: 'Rename engine type',
  STR_RENAME_VEHICLE: 'Rename vehicle',
  STR_PRESIDENT_NAME: 'President name',
  STR_RENAME_GROUP: 'Rename group',
  STR_START_OR_STOP_THIS_VEHICLE: 'Start or stop this vehicle',
  STR_CENTRE_THE_MAIN_VIEW_ON_THIS: 'Centre the main view on this vehicle',
  STR_SEND_THIS_VEHICLE_TO_A_DEPOT: 'Send this vehicle to a depot',
  STR_TURN_THIS_VEHICLE_AROUND: 'Turn this vehicle around',
  STR_REFIT_THIS_VEHICLE_TO_ANOTHER_CARGO: 'Refit this vehicle to another cargo',
  STR_SHOW_THIS_VEHICLES_ORDERS: 'Show this vehicle’s orders',
  STR_SHOW_THIS_VEHICLES_DETAILS: 'Show this vehicle’s details',
  STR_BUILD_A_COPY_OF_THIS_VEHICLE: 'Build a copy of this vehicle',
  STR_REVERSE_THE_DIRECTION_OF_THIS_TRAIN: 'Reverse the direction of this train',

  // ---- Q7: the literals the sweep's filter rejected for their
  // punctuation — each one a decision, listed in tools/loc-finish.py. ----
  STR_ONEWAY_PATH_SIGNAL: 'One-way path signal (no entry)',
  STR_PIN_WINDOW: 'Pin window (ctrl-click: remember)',
  STR_SORT_ORDER_TOOLTIP: 'Sort ascending / descending',
  STR_TREE_PICKER_TOOLTIP: 'Tree type grid + forest modes',
  STR_BRIDGE_TUNNEL: 'Bridge / Tunnel',
  STR_SIGNAL_PICKER_TOOLTIP: 'Signal type + drag density picker',
  STR_STATION_PICKER_TOOLTIP: 'Station platform / length / coverage picker',
  STR_ROAD_TRAM: 'Road / tram',
  STR_INCOME_GRAPH: 'Income graph (recent quarters)',
  STR_NO_DATA_YET: '(no data yet)',
  STR_NO_AIRCRAFT: '(no aircraft)',
  STR_AIRCRAFT_HANGARS: 'Aircraft / hangars',
  STR_HOTKEY_BIND_HINT: 'Click a command, then press the key to bind it (Esc cancels)',
  STR_NO_SIGNS_PLACED: '(no signs placed)',
  STR_RENAME_ENGINE_TOOLTIP: 'Rename the selected engine',

  // ---- Q8: the scenario editor's new tools (spec 99). ----
  // The two decoration labels the sweep missed: they sat inside a local `tb()`
  // helper rather than a `textBtn(` call, which is the shape the tool matches.
  STR_TRANSMITTER: 'Transmitter',
  STR_LIGHTHOUSE: 'Lighthouse',
  STR_PLACE_HOUSE: 'Place house',
  STR_RIVER: 'River',
  STR_START_YEAR_MINUS: '-10y',
  STR_START_YEAR_PLUS: '+10y',
  STR_SAVE_SCENARIO: 'Save scenario',
};

/** The formatter's live state: the pack in force, and its derived context. */
let pack: LangPack = { ...emptyPack(), strings: new Map(Object.entries(ENGLISH_STRINGS)) };
let ctx: FormatContext = contextOf(pack);

/** The pack currently in force. */
export function currentPack(): LangPack {
  return pack;
}

/** Swap the pack. Ids the new pack omits fall back to the built-in English. */
export function setPack(next: LangPack): void {
  const strings = new Map(Object.entries(ENGLISH_STRINGS));
  for (const [k, v] of next.strings) strings.set(k, v);
  pack = { ...next, strings };
  ctx = contextOf(pack);
}

/** Load a pack from an upstream-format `.txt` and install it. */
export function loadPackText(text: string): LangPack {
  const parsed = parseLangPack(text);
  setPack(parsed);
  return parsed;
}

/** Restore the built-in English pack. */
export function resetPack(): void {
  pack = { ...emptyPack(), strings: new Map(Object.entries(ENGLISH_STRINGS)) };
  ctx = contextOf(pack);
}

/**
 * Resolve and format a string id.
 *
 * A missing id renders as `[STR_THE_ID]` rather than as empty text or a throw
 * (spec 78 §5): empty looks like a layout bug and sends the report to the wrong
 * place, and a throw takes down a window over a cosmetic problem. The bracketed
 * id says what is wrong and where.
 */
export function str(id: string, ...params: StringParam[]): string {
  const text = pack.strings.get(id);
  if (text === undefined) return `[${id}]`;
  return formatString(text, params, ctx);
}

/** Whether an id resolves — for the migration checklist, not for rendering. */
export function hasString(id: string): boolean {
  return pack.strings.has(id);
}

/** Every id the built-in English pack defines. */
export function allStringIds(): string[] {
  return Object.keys(ENGLISH_STRINGS);
}


/* ------------------------------------------------------- Q7 (spec 98 §3) */

/** One selectable language. */
export interface LanguageOption {
  /** ISO code, as a `.lng` pack's `##isocode` gives it. */
  code: string;
  /** The language's name in English. */
  name: string;
  /** Its name in itself, which is what a picker should show. */
  ownName: string;
}

/**
 * The languages a build offers.
 *
 * English is built in — it *is* `ENGLISH_STRINGS`, so it needs no pack and can
 * never fail to load. Anything else is a `.lng` file fetched at pick time,
 * which is why this list is metadata rather than loaded packs: a picker that
 * had to load every language to show its own name would download all of them
 * to render a menu.
 */
export const LANGUAGES: readonly LanguageOption[] = [
  { code: 'en_GB', name: 'English', ownName: 'English' },
];

/** Where a `.lng` pack lives, by ISO code. */
export function languagePackUrl(code: string): string {
  return `assets/lang/${code}.lng`;
}

/**
 * Switch language. Returns whether the pack loaded — English always does,
 * because it needs no fetch.
 *
 * A failed fetch leaves the current pack in place rather than falling back to
 * an empty one: a half-loaded UI is worse than the previous language.
 */
export async function selectLanguage(code: string): Promise<boolean> {
  if (code === 'en_GB') {
    resetPack();
    return true;
  }
  try {
    const res = await fetch(languagePackUrl(code));
    if (!res.ok) return false;
    loadPackText(await res.text());
    return true;
  } catch {
    return false;
  }
}
