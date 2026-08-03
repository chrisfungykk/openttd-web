export { Randomizer, SimRandom, scaleToLimit, chance16I } from './random';
export { DAY_TICKS, MILLISECONDS_PER_TICK, TICKS_PER_SECOND } from './tick';
export { GameState } from './state';
export { Simulation } from './simulation';
export { CommandQueue, registerCommand, type Command, type CommandHandler } from './command';
export { StateHasher } from './hash';
export {
  GameMap,
  Slope,
  TileType,
  MIN_MAP_SIZE,
  MAX_MAP_SIZE,
  TILE_HEIGHT,
  type TileIndex,
} from './map';
export { TgpGenerator, DEFAULT_TGP, BORDERS_ALL, type TgpSettings, type LandscapeType } from './tgp';
export { Prices, PRICE_BASE, type PriceKey } from './prices';
export { Terraformer } from './terraform';
export { ClearGround, getClearGround, getClearDensity, makeClear, clearTileClearCost } from './clear';
export { TreeManager, TreeGrowth, TreeGround, getTreeCount, getTreeGrowth, getTreeType } from './trees';
export { TileLoop, TILE_UPDATE_FREQUENCY } from './tileloop';
export {
  Track, TrackBits, RailType, RailTileType, Foundation, RailBuilder,
  getTrackBits, getRailType, getRailTileType, isPlainRail, isRailTile,
  getDepotDirection, railBuildCost, railClearCost, railConvertCost,
  getRailFoundation, tracksOverlap,
} from './rail';
export {
  TunnelBridgeBuilder, BRIDGE_SPECS, calcBridgeLenCostFactor,
  isBridgeHead, isTunnelHead, getTunnelBridgeDirection, getBridgeType, hasBridgeAbove,
} from './tunnelbridge';
export { Train, TrainManager, TrainState, resetTrainIds } from './train';
export { RAIL_ENGINES, RailVehType, EngineClass, engineBuyCost, engineRunningCost } from './data/rail_engines';
export { RailPathfinder } from './pathfind';
export {
  computeConsistCache, getAcceleration, updateTrainSpeed, curveSpeedLimit,
  AccelModel, AccelStatus,
} from './train_physics';
export {
  SignalManager, SignalType, SignalVariant, hasSignals, hasSignalOnTrack,
  getSignalType, getSignalStateByTrackdir, getReservedTrackBits,
} from './signals';
export { StationManager, Station, isStationTile, getStationId, INITIAL_STATION_RATING } from './station';
export {
  RoadBits, RoadBuilder, RoadTileType, RoadVehicleManager, RvState,
  getRoadBits, getRoadTileType, isRoadTile, isBayStop, resetRvIds,
} from './road';
export { ROAD_ENGINES, roadEngineBuyCost } from './data/road_engines';
export { TownManager, Town, isHouseTile, getHouseType, getHouseTownId, TOWN_GROWTH_TICKS } from './town';
export { HOUSE_SPECS } from './data/houses';
export { englishOriginalTownName } from './data/townnames';
export { IndustryManager, Industry, Economy, isIndustryTile, INDUSTRY_PRODUCE_TICKS } from './industry';
export { INDUSTRY_SPECS } from './data/industries';
export { WaterAirManager, Ship, Aircraft, VState, resetWaterAirIds, stationTypeAt } from './watervehicles';
export { SHIP_ENGINES, AIRCRAFT_ENGINES } from './data/water_air_engines';
// Q1: the airport table is now year-gated, so the build toolbar needs it —
// through the public index, since `src/ui/pix` may not reach into sim internals.
export {
  AIRPORT_SPECS, availableAirports, isAirportAvailable, airportCapacity, airportCatchment,
  type AirportSpec,
} from './data/airports';
export { LinkGraph, FleetManager, DistributionMode } from './linkgraph';
export { CARGO_SPECS, transportedGoodsIncome, CARGO_AGING_TICKS } from './data/cargo';
export {
  isValidVehicleName, serviceIntervalClamped, changeServiceInterval, refitMask,
  refitCost, refitCostFactor, CargoClass, CARGO_CLASSES, DEF_SERVINT_DAYS,
  MIN_SERVINT_DAYS, MAX_SERVINT_DAYS, MIN_SERVINT_PERCENT, MAX_SERVINT_PERCENT,
  MAX_LENGTH_VEHICLE_NAME_CHARS, type VehicleKind, type RefitEngineKind,
} from './vehicle_manage';
export {
  Group, GroupManager, GroupFlag, FreeNumberGenerator,
  ALL_GROUP, DEFAULT_GROUP, NEW_GROUP, INVALID_GROUP, INVALID_COLOUR, COLOUR_END,
  MAX_LENGTH_GROUP_NAME_CHARS, VEHICLE_PROFIT_MIN_AGE,
  isAllGroupId, isDefaultGroupId, isRealGroupId,
  type GroupVehicle, type GroupVehicleType, type GroupStatistics, type GroupManagerState,
} from './groups';
export {
  RenewList, checkAutoreplaceValidity, defaultAutoreplaceSettings, enginesHaveCargoInCommon,
  isEngineBuildable, needsAutorenewing, newCargoTypeForReplace, newEngineType,
  NO_REFIT, CARGO_IMPOSSIBLE,
  type AutoreplaceSettings, type EngineRenew, type RenewEngine, type RenewVehicle,
} from './autoreplace';
