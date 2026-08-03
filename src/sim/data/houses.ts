/**
 * House specifications — all 110 default houses, exact port.
 *
 * Upstream: ref/openttd @ 15.3, src/table/town_land.h:1812-2279
 * (_original_house_specs MS rows). Extracted mechanically; values verbatim.
 * Climate codes: T temperate, Ab subarctic-below-snow, Aa subarctic-above-snow,
 * S subtropic, Y toyland. Zones: 0 edge..4 centre.
 */

import { HOUSE_SPECS_EXT } from './houses_ext';

export interface HouseSpec {
  id: number;
  minYear: number;
  population: number;
  removalCost: number;
  name: string;
  removeRatingDecrease: number;
  mailGeneration: number;
  acceptPassengers: number;
  acceptMail: number;
  acceptGoods: number;
  size: '1x1' | '1x2' | '2x1' | '2x2';
  climates: string[];
  zones: number[];
}

export const HOUSE_SPECS: readonly HouseSpec[] = [
  { id: 0x00, minYear: 1963, population: 187, removalCost: 150, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 140, mailGeneration: 70, acceptPassengers: 8, acceptMail: 3, acceptGoods: 4, size: '1x1', climates: ['T'], zones: [4] },
  { id: 0x01, minYear: 1957, population: 85, removalCost: 140, name: 'OFFICE_BLOCK_1', removeRatingDecrease: 130, mailGeneration: 55, acceptPassengers: 8, acceptMail: 3, acceptGoods: 4, size: '1x1', climates: ['T'], zones: [3, 4] },
  { id: 0x02, minYear: 1968, population: 40, removalCost: 100, name: 'SMALL_BLOCK_OF_FLATS_1', removeRatingDecrease: 90, mailGeneration: 20, acceptPassengers: 8, acceptMail: 3, acceptGoods: 1, size: '1x1', climates: ['T'], zones: [1, 2, 3] },
  { id: 0x03, minYear: 0, population: 5, removalCost: 90, name: 'CHURCH_1', removeRatingDecrease: 230, mailGeneration: 2, acceptPassengers: 2, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: ['T'], zones: [0, 1, 2, 3] },
  { id: 0x04, minYear: 1975, population: 220, removalCost: 160, name: 'LARGE_OFFICE_BLOCK_1', removeRatingDecrease: 160, mailGeneration: 85, acceptPassengers: 10, acceptMail: 4, acceptGoods: 6, size: '1x1', climates: ['T', 'Ab', 'S'], zones: [4] },
  { id: 0x05, minYear: 1975, population: 220, removalCost: 160, name: 'LARGE_OFFICE_BLOCK_1', removeRatingDecrease: 160, mailGeneration: 85, acceptPassengers: 10, acceptMail: 4, acceptGoods: 6, size: '1x1', climates: ['Aa'], zones: [4] },
  { id: 0x06, minYear: 0, population: 30, removalCost: 80, name: 'TOWN_HOUSES_1', removeRatingDecrease: 80, mailGeneration: 12, acceptPassengers: 4, acceptMail: 1, acceptGoods: 0, size: '1x1', climates: ['T'], zones: [0, 1, 2, 3] },
  { id: 0x07, minYear: 1959, population: 140, removalCost: 180, name: 'HOTEL_1', removeRatingDecrease: 150, mailGeneration: 22, acceptPassengers: 6, acceptMail: 1, acceptGoods: 2, size: '1x2', climates: ['T'], zones: [2, 4] },
  { id: 0x08, minYear: 1959, population: 0, removalCost: 180, name: 'HOTEL_1', removeRatingDecrease: 150, mailGeneration: 22, acceptPassengers: 6, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: [], zones: [] },
  { id: 0x09, minYear: 1945, population: 0, removalCost: 65, name: 'STATUE_1', removeRatingDecrease: 40, mailGeneration: 0, acceptPassengers: 2, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: ['T', 'Ab', 'S'], zones: [3, 4] },
  { id: 0x0A, minYear: 1945, population: 0, removalCost: 65, name: 'FOUNTAIN_1', removeRatingDecrease: 40, mailGeneration: 0, acceptPassengers: 2, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: ['T', 'Ab', 'S'], zones: [4] },
  { id: 0x0B, minYear: 0, population: 0, removalCost: 60, name: 'PARK_1', removeRatingDecrease: 75, mailGeneration: 0, acceptPassengers: 2, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: ['T'], zones: [2] },
  { id: 0x0C, minYear: 1935, population: 0, removalCost: 60, name: 'PARK_1', removeRatingDecrease: 75, mailGeneration: 0, acceptPassengers: 2, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: ['T'], zones: [3] },
  { id: 0x0D, minYear: 1951, population: 150, removalCost: 130, name: 'OFFICE_BLOCK_2', removeRatingDecrease: 110, mailGeneration: 65, acceptPassengers: 8, acceptMail: 2, acceptGoods: 4, size: '1x1', climates: ['T'], zones: [3, 4] },
  { id: 0x0E, minYear: 1930, population: 95, removalCost: 110, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 100, mailGeneration: 48, acceptPassengers: 6, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: ['T'], zones: [2, 3, 4] },
  { id: 0x0F, minYear: 1930, population: 95, removalCost: 105, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 100, mailGeneration: 48, acceptPassengers: 6, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: ['T'], zones: [2, 3, 4] },
  { id: 0x10, minYear: 1930, population: 95, removalCost: 107, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 100, mailGeneration: 48, acceptPassengers: 6, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: ['T'], zones: [2, 3, 4] },
  { id: 0x11, minYear: 1977, population: 130, removalCost: 200, name: 'MODERN_OFFICE_BUILDING_1', removeRatingDecrease: 150, mailGeneration: 50, acceptPassengers: 10, acceptMail: 3, acceptGoods: 6, size: '1x1', climates: ['T', 'Ab', 'S'], zones: [4] },
  { id: 0x12, minYear: 1983, population: 6, removalCost: 145, name: 'WAREHOUSE_1', removeRatingDecrease: 110, mailGeneration: 10, acceptPassengers: 6, acceptMail: 3, acceptGoods: 8, size: '1x1', climates: ['T'], zones: [4] },
  { id: 0x13, minYear: 1985, population: 110, removalCost: 155, name: 'OFFICE_BLOCK_3', removeRatingDecrease: 110, mailGeneration: 55, acceptPassengers: 6, acceptMail: 2, acceptGoods: 6, size: '1x1', climates: ['T'], zones: [4] },
  { id: 0x14, minYear: 0, population: 65, removalCost: 250, name: 'STADIUM_1', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 4, acceptMail: 0, acceptGoods: 0, size: '2x2', climates: ['T'], zones: [0, 1, 2, 3] },
  { id: 0x15, minYear: 0, population: 0, removalCost: 250, name: 'STADIUM_1', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 4, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: [], zones: [] },
  { id: 0x16, minYear: 0, population: 0, removalCost: 250, name: 'STADIUM_1', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 4, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: [], zones: [] },
  { id: 0x17, minYear: 0, population: 0, removalCost: 250, name: 'STADIUM_1', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 4, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: [], zones: [] },
  { id: 0x18, minYear: 0, population: 15, removalCost: 70, name: 'OLD_HOUSES_1', removeRatingDecrease: 75, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 0, size: '1x1', climates: ['T'], zones: [0, 1] },
  { id: 0x19, minYear: 0, population: 12, removalCost: 75, name: 'COTTAGES_1', removeRatingDecrease: 75, mailGeneration: 7, acceptPassengers: 3, acceptMail: 1, acceptGoods: 0, size: '1x1', climates: ['T'], zones: [0] },
  { id: 0x1A, minYear: 1931, population: 13, removalCost: 71, name: 'HOUSES_1', removeRatingDecrease: 75, mailGeneration: 8, acceptPassengers: 3, acceptMail: 1, acceptGoods: 0, size: '1x1', climates: ['T'], zones: [0, 1, 2, 3] },
  { id: 0x1B, minYear: 1935, population: 100, removalCost: 135, name: 'FLATS_1', removeRatingDecrease: 100, mailGeneration: 35, acceptPassengers: 7, acceptMail: 2, acceptGoods: 2, size: '1x1', climates: ['T'], zones: [2, 3, 4] },
  { id: 0x1C, minYear: 1963, population: 170, removalCost: 145, name: 'TALL_OFFICE_BLOCK_2', removeRatingDecrease: 170, mailGeneration: 50, acceptPassengers: 8, acceptMail: 3, acceptGoods: 3, size: '1x1', climates: ['T'], zones: [2, 3, 4] },
  { id: 0x1D, minYear: 0, population: 100, removalCost: 132, name: 'SHOPS_AND_OFFICES_2', removeRatingDecrease: 135, mailGeneration: 40, acceptPassengers: 6, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: ['T'], zones: [2, 3, 4] },
  { id: 0x1E, minYear: 1973, population: 180, removalCost: 155, name: 'SHOPS_AND_OFFICES_3', removeRatingDecrease: 180, mailGeneration: 64, acceptPassengers: 8, acceptMail: 3, acceptGoods: 3, size: '1x1', climates: ['T', 'S'], zones: [2, 4] },
  { id: 0x1F, minYear: 0, population: 35, removalCost: 220, name: 'THEATER_1', removeRatingDecrease: 230, mailGeneration: 23, acceptPassengers: 8, acceptMail: 2, acceptGoods: 2, size: '1x1', climates: ['T'], zones: [3, 4] },
  { id: 0x20, minYear: 1958, population: 65, removalCost: 250, name: 'STADIUM_2', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 4, acceptMail: 0, acceptGoods: 0, size: '2x2', climates: ['T', 'Ab', 'S'], zones: [0, 1, 2, 3] },
  { id: 0x21, minYear: 1958, population: 0, removalCost: 250, name: 'STADIUM_2', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 4, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: [], zones: [] },
  { id: 0x22, minYear: 1958, population: 0, removalCost: 250, name: 'STADIUM_2', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 4, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: [], zones: [] },
  { id: 0x23, minYear: 1958, population: 0, removalCost: 250, name: 'STADIUM_2', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 4, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: [], zones: [] },
  { id: 0x24, minYear: 2000, population: 140, removalCost: 170, name: 'OFFICES_1', removeRatingDecrease: 250, mailGeneration: 65, acceptPassengers: 8, acceptMail: 3, acceptGoods: 2, size: '1x1', climates: ['T', 'Ab', 'S'], zones: [3, 4] },
  { id: 0x25, minYear: 0, population: 15, removalCost: 70, name: 'HOUSES_2', removeRatingDecrease: 75, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Ab'], zones: [0, 1] },
  { id: 0x26, minYear: 0, population: 15, removalCost: 70, name: 'HOUSES_2', removeRatingDecrease: 75, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Aa'], zones: [0, 1] },
  { id: 0x27, minYear: 1945, population: 35, removalCost: 210, name: 'CINEMA_1', removeRatingDecrease: 230, mailGeneration: 23, acceptPassengers: 8, acceptMail: 2, acceptGoods: 2, size: '1x1', climates: ['T'], zones: [2, 3, 4] },
  { id: 0x28, minYear: 1983, population: 180, removalCost: 250, name: 'SHOPPING_MALL_1', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 8, acceptMail: 2, acceptGoods: 3, size: '2x2', climates: ['T'], zones: [1, 2, 3, 4] },
  { id: 0x29, minYear: 1983, population: 0, removalCost: 250, name: 'SHOPPING_MALL_1', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 8, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: [], zones: [] },
  { id: 0x2A, minYear: 1983, population: 0, removalCost: 250, name: 'SHOPPING_MALL_1', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 8, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: [], zones: [] },
  { id: 0x2B, minYear: 1983, population: 0, removalCost: 250, name: 'SHOPPING_MALL_1', removeRatingDecrease: 300, mailGeneration: 5, acceptPassengers: 8, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: [], zones: [] },
  { id: 0x2C, minYear: 0, population: 80, removalCost: 100, name: 'FLATS_1', removeRatingDecrease: 90, mailGeneration: 20, acceptPassengers: 5, acceptMail: 2, acceptGoods: 2, size: '1x1', climates: ['Ab'], zones: [2, 3, 4] },
  { id: 0x2D, minYear: 0, population: 80, removalCost: 100, name: 'FLATS_1', removeRatingDecrease: 90, mailGeneration: 20, acceptPassengers: 5, acceptMail: 2, acceptGoods: 2, size: '1x1', climates: ['Aa'], zones: [2, 3, 4] },
  { id: 0x2E, minYear: 0, population: 16, removalCost: 70, name: 'HOUSES_2', removeRatingDecrease: 70, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['Ab'], zones: [0, 1, 2, 3] },
  { id: 0x2F, minYear: 0, population: 16, removalCost: 70, name: 'HOUSES_2', removeRatingDecrease: 70, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['Aa'], zones: [0, 1, 2, 3] },
  { id: 0x30, minYear: 0, population: 14, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 70, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['Ab'], zones: [0, 1, 2] },
  { id: 0x31, minYear: 0, population: 14, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 70, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['Aa'], zones: [0, 1, 2] },
  { id: 0x32, minYear: 1966, population: 135, removalCost: 150, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 120, mailGeneration: 60, acceptPassengers: 8, acceptMail: 3, acceptGoods: 4, size: '1x1', climates: ['Ab', 'S'], zones: [3, 4] },
  { id: 0x33, minYear: 1966, population: 135, removalCost: 150, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 120, mailGeneration: 60, acceptPassengers: 8, acceptMail: 3, acceptGoods: 4, size: '1x1', climates: ['Aa'], zones: [3, 4] },
  { id: 0x34, minYear: 1970, population: 170, removalCost: 170, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 130, mailGeneration: 70, acceptPassengers: 9, acceptMail: 3, acceptGoods: 4, size: '1x1', climates: ['Ab'], zones: [3, 4] },
  { id: 0x35, minYear: 1970, population: 170, removalCost: 170, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 130, mailGeneration: 70, acceptPassengers: 9, acceptMail: 3, acceptGoods: 4, size: '1x1', climates: ['Aa'], zones: [3, 4] },
  { id: 0x36, minYear: 1974, population: 210, removalCost: 200, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 140, mailGeneration: 80, acceptPassengers: 10, acceptMail: 3, acceptGoods: 5, size: '1x1', climates: ['Ab', 'S'], zones: [3, 4] },
  { id: 0x37, minYear: 1974, population: 210, removalCost: 200, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 140, mailGeneration: 80, acceptPassengers: 10, acceptMail: 3, acceptGoods: 5, size: '1x1', climates: ['Aa'], zones: [3, 4] },
  { id: 0x38, minYear: 0, population: 10, removalCost: 60, name: 'HOUSES_2', removeRatingDecrease: 60, mailGeneration: 5, acceptPassengers: 2, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Ab'], zones: [0] },
  { id: 0x39, minYear: 0, population: 10, removalCost: 60, name: 'HOUSES_2', removeRatingDecrease: 60, mailGeneration: 5, acceptPassengers: 2, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Aa'], zones: [0] },
  { id: 0x3A, minYear: 0, population: 25, removalCost: 100, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 80, mailGeneration: 20, acceptPassengers: 3, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Ab'], zones: [1, 2, 3, 4] },
  { id: 0x3B, minYear: 0, population: 25, removalCost: 100, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 80, mailGeneration: 20, acceptPassengers: 3, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Aa'], zones: [1, 2, 3, 4] },
  { id: 0x3C, minYear: 0, population: 6, removalCost: 85, name: 'CHURCH_1', removeRatingDecrease: 230, mailGeneration: 2, acceptPassengers: 2, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: ['Ab'], zones: [0, 1, 2, 3] },
  { id: 0x3D, minYear: 0, population: 6, removalCost: 85, name: 'CHURCH_1', removeRatingDecrease: 230, mailGeneration: 2, acceptPassengers: 2, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: ['Aa'], zones: [0, 1, 2, 3] },
  { id: 0x3E, minYear: 0, population: 17, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 80, mailGeneration: 7, acceptPassengers: 3, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Ab'], zones: [0, 1, 2] },
  { id: 0x3F, minYear: 0, population: 17, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 80, mailGeneration: 7, acceptPassengers: 3, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Aa'], zones: [0, 1, 2] },
  { id: 0x40, minYear: 0, population: 90, removalCost: 140, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 110, mailGeneration: 45, acceptPassengers: 6, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: ['Ab'], zones: [2, 3, 4] },
  { id: 0x41, minYear: 0, population: 90, removalCost: 140, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 110, mailGeneration: 45, acceptPassengers: 6, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: ['Aa'], zones: [2, 3, 4] },
  { id: 0x42, minYear: 1972, population: 140, removalCost: 160, name: 'HOTEL_1', removeRatingDecrease: 160, mailGeneration: 25, acceptPassengers: 6, acceptMail: 1, acceptGoods: 3, size: '1x2', climates: ['Ab'], zones: [2, 3, 4] },
  { id: 0x43, minYear: 1972, population: 0, removalCost: 160, name: 'HOTEL_1', removeRatingDecrease: 160, mailGeneration: 25, acceptPassengers: 6, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: [], zones: [] },
  { id: 0x44, minYear: 1972, population: 140, removalCost: 160, name: 'HOTEL_1', removeRatingDecrease: 160, mailGeneration: 25, acceptPassengers: 6, acceptMail: 1, acceptGoods: 3, size: '1x2', climates: ['Aa'], zones: [2, 3, 4] },
  { id: 0x45, minYear: 1972, population: 0, removalCost: 160, name: 'HOTEL_1', removeRatingDecrease: 160, mailGeneration: 25, acceptPassengers: 6, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: [], zones: [] },
  { id: 0x46, minYear: 1963, population: 105, removalCost: 130, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 105, mailGeneration: 50, acceptPassengers: 7, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: ['Ab', 'S'], zones: [2, 3, 4] },
  { id: 0x47, minYear: 1963, population: 105, removalCost: 130, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 105, mailGeneration: 50, acceptPassengers: 7, acceptMail: 2, acceptGoods: 3, size: '1x1', climates: ['Aa'], zones: [2, 3, 4] },
  { id: 0x48, minYear: 1978, population: 190, removalCost: 190, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 135, mailGeneration: 75, acceptPassengers: 9, acceptMail: 3, acceptGoods: 4, size: '1x1', climates: ['Ab'], zones: [3, 4] },
  { id: 0x49, minYear: 1978, population: 190, removalCost: 190, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 135, mailGeneration: 75, acceptPassengers: 9, acceptMail: 3, acceptGoods: 4, size: '1x1', climates: ['Aa'], zones: [3, 4] },
  { id: 0x4A, minYear: 1967, population: 250, removalCost: 140, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 200, mailGeneration: 60, acceptPassengers: 7, acceptMail: 2, acceptGoods: 2, size: '2x1', climates: ['Ab'], zones: [2, 3, 4] },
  { id: 0x4B, minYear: 1967, population: 0, removalCost: 140, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 200, mailGeneration: 60, acceptPassengers: 7, acceptMail: 2, acceptGoods: 2, size: '1x1', climates: [], zones: [] },
  { id: 0x4C, minYear: 1967, population: 250, removalCost: 140, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 200, mailGeneration: 60, acceptPassengers: 7, acceptMail: 2, acceptGoods: 2, size: '2x1', climates: ['Aa'], zones: [2, 3, 4] },
  { id: 0x4D, minYear: 1967, population: 0, removalCost: 140, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 200, mailGeneration: 60, acceptPassengers: 7, acceptMail: 2, acceptGoods: 2, size: '1x1', climates: [], zones: [] },
  { id: 0x4E, minYear: 0, population: 16, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 80, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['S'], zones: [1, 2, 3, 4] },
  { id: 0x4F, minYear: 0, population: 16, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 80, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['S'], zones: [1, 2, 3, 4] },
  { id: 0x50, minYear: 0, population: 16, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 80, mailGeneration: 5, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['S'], zones: [1, 2, 3, 4] },
  { id: 0x51, minYear: 0, population: 7, removalCost: 30, name: 'HOUSES_2', removeRatingDecrease: 30, mailGeneration: 4, acceptPassengers: 3, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['S'], zones: [0] },
  { id: 0x52, minYear: 0, population: 45, removalCost: 130, name: 'FLATS_1', removeRatingDecrease: 95, mailGeneration: 15, acceptPassengers: 6, acceptMail: 2, acceptGoods: 1, size: '1x1', climates: ['S'], zones: [2, 3, 4] },
  { id: 0x53, minYear: 0, population: 8, removalCost: 90, name: 'CHURCH_1', removeRatingDecrease: 200, mailGeneration: 3, acceptPassengers: 2, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: ['S'], zones: [1, 2, 3] },
  { id: 0x54, minYear: 0, population: 18, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 80, mailGeneration: 7, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['S'], zones: [1, 2, 3, 4] },
  { id: 0x55, minYear: 1973, population: 90, removalCost: 110, name: 'FLATS_1', removeRatingDecrease: 95, mailGeneration: 24, acceptPassengers: 6, acceptMail: 2, acceptGoods: 1, size: '1x1', climates: ['S'], zones: [2, 3, 4] },
  { id: 0x56, minYear: 1962, population: 120, removalCost: 120, name: 'FLATS_1', removeRatingDecrease: 95, mailGeneration: 25, acceptPassengers: 6, acceptMail: 2, acceptGoods: 1, size: '1x1', climates: ['S'], zones: [2, 3, 4] },
  { id: 0x57, minYear: 1984, population: 250, removalCost: 190, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 140, mailGeneration: 80, acceptPassengers: 8, acceptMail: 3, acceptGoods: 4, size: '2x1', climates: ['S'], zones: [3, 4] },
  { id: 0x58, minYear: 1984, population: 0, removalCost: 190, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 140, mailGeneration: 80, acceptPassengers: 8, acceptMail: 3, acceptGoods: 4, size: '1x1', climates: ['S'], zones: [] },
  { id: 0x59, minYear: 0, population: 80, removalCost: 110, name: 'FLATS_1', removeRatingDecrease: 95, mailGeneration: 23, acceptPassengers: 6, acceptMail: 2, acceptGoods: 1, size: '1x1', climates: ['S'], zones: [2, 3, 4] },
  { id: 0x5A, minYear: 1993, population: 180, removalCost: 180, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 150, mailGeneration: 90, acceptPassengers: 8, acceptMail: 3, acceptGoods: 4, size: '1x1', climates: ['S'], zones: [2, 3, 4] },
  { id: 0x5B, minYear: 0, population: 8, removalCost: 90, name: 'CHURCH_1', removeRatingDecrease: 200, mailGeneration: 3, acceptPassengers: 2, acceptMail: 0, acceptGoods: 0, size: '1x1', climates: ['Y'], zones: [0, 1, 2, 3, 4] },
  { id: 0x5C, minYear: 0, population: 18, removalCost: 90, name: 'HOUSES_2', removeRatingDecrease: 90, mailGeneration: 5, acceptPassengers: 6, acceptMail: 2, acceptGoods: 2, size: '1x1', climates: ['Y'], zones: [0, 1, 2, 3, 4] },
  { id: 0x5D, minYear: 0, population: 7, removalCost: 70, name: 'HOUSES_2', removeRatingDecrease: 50, mailGeneration: 3, acceptPassengers: 3, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Y'], zones: [0, 1] },
  { id: 0x5E, minYear: 0, population: 15, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 75, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['Y'], zones: [0, 1, 2, 3] },
  { id: 0x5F, minYear: 0, population: 17, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 75, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['Y'], zones: [0, 1, 2, 3] },
  { id: 0x60, minYear: 0, population: 19, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 75, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['Y'], zones: [0, 1, 2, 3] },
  { id: 0x61, minYear: 0, population: 21, removalCost: 80, name: 'HOUSES_2', removeRatingDecrease: 75, mailGeneration: 6, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['Y'], zones: [0, 1, 2, 3] },
  { id: 0x62, minYear: 0, population: 75, removalCost: 160, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 130, mailGeneration: 20, acceptPassengers: 8, acceptMail: 4, acceptGoods: 2, size: '1x1', climates: ['Y'], zones: [2, 3, 4] },
  { id: 0x63, minYear: 0, population: 35, removalCost: 90, name: 'HOUSES_2', removeRatingDecrease: 80, mailGeneration: 9, acceptPassengers: 4, acceptMail: 1, acceptGoods: 2, size: '1x2', climates: ['Y'], zones: [0, 1, 2, 3, 4] },
  { id: 0x64, minYear: 0, population: 0, removalCost: 90, name: 'HOUSES_2', removeRatingDecrease: 80, mailGeneration: 0, acceptPassengers: 4, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: [], zones: [] },
  { id: 0x65, minYear: 0, population: 85, removalCost: 150, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 130, mailGeneration: 18, acceptPassengers: 8, acceptMail: 4, acceptGoods: 2, size: '1x1', climates: ['Y'], zones: [2, 3, 4] },
  { id: 0x66, minYear: 0, population: 11, removalCost: 60, name: 'IGLOO_1', removeRatingDecrease: 45, mailGeneration: 3, acceptPassengers: 3, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Y'], zones: [0] },
  { id: 0x67, minYear: 0, population: 10, removalCost: 60, name: 'TEPEES_1', removeRatingDecrease: 45, mailGeneration: 3, acceptPassengers: 3, acceptMail: 1, acceptGoods: 1, size: '1x1', climates: ['Y'], zones: [0] },
  { id: 0x68, minYear: 0, population: 67, removalCost: 140, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 130, mailGeneration: 22, acceptPassengers: 8, acceptMail: 4, acceptGoods: 4, size: '1x1', climates: ['Y'], zones: [2, 3, 4] },
  { id: 0x69, minYear: 0, population: 86, removalCost: 145, name: 'SHOPS_AND_OFFICES_1', removeRatingDecrease: 130, mailGeneration: 23, acceptPassengers: 8, acceptMail: 4, acceptGoods: 4, size: '1x1', climates: ['Y'], zones: [2, 3, 4] },
  { id: 0x6A, minYear: 0, population: 95, removalCost: 165, name: 'TALL_OFFICE_BLOCK_1', removeRatingDecrease: 130, mailGeneration: 28, acceptPassengers: 8, acceptMail: 4, acceptGoods: 2, size: '1x1', climates: ['Y'], zones: [2, 3, 4] },
  { id: 0x6B, minYear: 0, population: 30, removalCost: 90, name: 'STATUE_1', removeRatingDecrease: 70, mailGeneration: 10, acceptPassengers: 4, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['Y'], zones: [2, 3, 4] },
  { id: 0x6C, minYear: 0, population: 25, removalCost: 75, name: 'TEAPOT_HOUSE_1', removeRatingDecrease: 65, mailGeneration: 8, acceptPassengers: 3, acceptMail: 1, acceptGoods: 2, size: '1x1', climates: ['Y'], zones: [0, 1, 2, 3, 4] },
  { id: 0x6D, minYear: 0, population: 18, removalCost: 85, name: 'PIGGY_BANK_1', removeRatingDecrease: 95, mailGeneration: 7, acceptPassengers: 3, acceptMail: 2, acceptGoods: 4, size: '1x1', climates: ['Y'], zones: [0, 1, 2, 3, 4] },
];

/**
 * House lookup by id (R1.6) — replaces the O(110) `HOUSE_SPECS.find(...)` on the
 * render + town hot paths. Keeps the FIRST occurrence of each id, so it is a
 * drop-in for `.find(h => h.id === x)` even if ids ever repeated (determinism-safe).
 */
export const HOUSE_BY_ID: ReadonlyMap<number, HouseSpec> = (() => {
  const m = new Map<number, HouseSpec>();
  for (const h of HOUSE_SPECS) if (!m.has(h.id)) m.set(h.id, h);
  return m;
})();

// ---- R3 (spec 102 §1): the fields the first extraction left behind --------

/**
 * `BuildingFlags` bit numbers (house.h:37-46), and the derived masks
 * (house.h:48-52) that decide a house's footprint.
 *
 * The naming is a trap worth stating once: `Size2x1` means "two tiles along
 * **x**", so it belongs to `BUILDING_2_TILES_X`, and `Size1x2` to
 * `BUILDING_2_TILES_Y`. Our `size` string says the same thing in the same
 * order, which is why `footprintOf` can read either.
 */
export const BuildingFlag = {
  Size1x1: 1 << 0,
  NotSloped: 1 << 1,
  Size2x1: 1 << 2,
  Size1x2: 1 << 3,
  Size2x2: 1 << 4,
  IsAnimated: 1 << 5,
  IsChurch: 1 << 6,
  IsStadium: 1 << 7,
} as const;

/** A spec with any of these is a *placeable* house rather than a continuation tile. */
export const BUILDING_HAS_1_TILE =
  BuildingFlag.Size1x1 | BuildingFlag.Size2x1 | BuildingFlag.Size1x2 | BuildingFlag.Size2x2;
export const BUILDING_2_TILES_X = BuildingFlag.Size2x1 | BuildingFlag.Size2x2;
export const BUILDING_2_TILES_Y = BuildingFlag.Size1x2 | BuildingFlag.Size2x2;
export const BUILDING_HAS_4_TILES = BuildingFlag.Size2x2;

/**
 * `HouseZone` bit numbers (house.h:54-68).
 *
 * One 16-bit mask carries both halves of upstream's single availability test:
 * the five town-radius zones in bits 0-4 and the five climates in bits 11-15.
 * `TryBuildTownHouse` builds a `zones` value holding the tile's zone bit plus
 * the map's climate bit and asks whether the spec's mask contains **both**
 * (town_cmd.cpp:2843) — so one `AND` replaces our two array scans, and the
 * arctic split (above vs below the snow line, decided per tile) becomes
 * expressible, which it was not before.
 */
export const HouseZone = {
  TownEdge: 1 << 0,
  TownOutskirt: 1 << 1,
  TownOuterSuburb: 1 << 2,
  TownInnerSuburb: 1 << 3,
  TownCentre: 1 << 4,
  ClimateSubarcticAboveSnow: 1 << 11,
  ClimateTemperate: 1 << 12,
  ClimateSubarcticBelowSnow: 1 << 13,
  ClimateSubtropic: 1 << 14,
  ClimateToyland: 1 << 15,
} as const;

/**
 * The values `MS()` fixes for every original house (town_land.h:1793-1817), so
 * they are constants here rather than 110 identical columns.
 *
 * `DEFAULT_HOUSE_PROBABILITY` is upstream's "standard value" of 16 — every
 * original house carries it, and only a NewGRF can vary it (Action 0 property
 * 0x1F). The weighted pick is therefore *uniform over the candidate set* for a
 * GRF-less game, which is worth knowing before reading a distribution test:
 * what changed in R3 is the size of that set, not the weighting inside it.
 */
export const DEFAULT_HOUSE_PROBABILITY = 16;
/** `minimum_life` — years before the town may rebuild the house. */
export const DEFAULT_HOUSE_MIN_LIFE = 0;

/** Merged view: the spec-10 fields plus the R3 ones, keyed by id. */
export interface HouseSpecFull extends HouseSpec {
  /** Last calendar year the house may be built. */
  maxYear: number;
  /** `BuildingFlags` bitfield. */
  flags: number;
  /** `HouseZones` mask — zones bits 0-4, climates bits 11-15. */
  availability: number;
  /** Relative weight in the pick; 16 for every original house. */
  probability: number;
}

/**
 * The two tables joined, in table order.
 *
 * They are separate files because they come from different reads of the same
 * upstream array and each is generated: joining them in a third place keeps
 * both regenerable without a merge conflict, and keeps the join itself one
 * obvious loop rather than an edit spread over 110 lines.
 */
export const HOUSE_SPECS_FULL: readonly HouseSpecFull[] = HOUSE_SPECS.map((h, i) => {
  const ext = HOUSE_SPECS_EXT[i];
  if (!ext || ext.id !== h.id) {
    throw new Error(`houses: table mismatch at ${i} (${h.id} vs ${ext?.id})`);
  }
  return {
    ...h,
    maxYear: ext.maxYear,
    flags: ext.flags,
    availability: ext.availability,
    probability: DEFAULT_HOUSE_PROBABILITY,
  };
});

export const HOUSE_FULL_BY_ID: ReadonlyMap<number, HouseSpecFull> = (() => {
  const m = new Map<number, HouseSpecFull>();
  for (const h of HOUSE_SPECS_FULL) if (!m.has(h.id)) m.set(h.id, h);
  return m;
})();

/** Footprint width/height from the `BuildingFlags`, as upstream reads it. */
export function footprintOf(flags: number): { w: number; h: number } {
  return {
    w: (flags & BUILDING_2_TILES_X) !== 0 ? 2 : 1,
    h: (flags & BUILDING_2_TILES_Y) !== 0 ? 2 : 1,
  };
}
