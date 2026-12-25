import { getBiomeLayout } from './biomes';

export {
  roadPoint,
  type Route,
} from './biomes';

const base = getBiomeLayout('industrial');

export const ROAD_HALF = base.roadHalf;
export const CANAL_HALF = base.channelHalf;

export const ROUNDABOUTS = base.rings;
export const BOULEVARDS = base.roads;
export const RINGS = base.loops;

export const CANAL_ROUTE = base.channels[0];

export const TRAFFIC_ROUTES = base.traffic;
export const CITY_LOTS = base.lots;

export const isOnRoad = base.isOnRoad;
export const isOnWater = base.isOnWater;
