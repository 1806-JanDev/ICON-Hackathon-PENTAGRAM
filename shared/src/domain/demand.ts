import { SERVICES } from './services';
import { logNormal, poisson, type Random } from './random';
import type { ServiceCode } from './types';

/**
 * Synthetic demand model (design.md section 10). Shared by the seed data,
 * the simulation tick and tests, so all three describe the same "world".
 */

/** Relative traffic by business hour. */
export const HOUR_SHAPE: Readonly<Record<number, number>> = {
  8: 0.6, 9: 0.9, 10: 1.2, 11: 1.3, 12: 1.0, 13: 1.1, 14: 1.0, 15: 0.9, 16: 0.8, 17: 0.5,
};

/** Relative traffic by weekday, 0 = Sunday. Friday is payday, Saturday is busiest. */
export const DAY_SHAPE: readonly number[] = [0.7, 1.1, 1.0, 1.0, 1.0, 1.2, 1.3];

/** Average arrivals per hour for a branch with demand factor 1. */
export const BASE_RATE: Readonly<Record<ServiceCode, number>> = {
  pawning: 6,
  'remittance-receive': 7,
  'remittance-send': 4,
  'bills-payment': 5,
  insurance: 1,
};

export const NO_SHOW_PROBABILITY = 0.05;
export const SERVICE_TIME_SIGMA = 0.35;

/** Expected arrivals per hour. Hours outside business hours have no demand. */
export function arrivalRate(service: ServiceCode, demandFactor: number, hour: number, weekday: number): number {
  const hourShape = HOUR_SHAPE[hour] ?? 0;
  const dayShape = DAY_SHAPE[weekday] ?? 1;
  return BASE_RATE[service] * demandFactor * hourShape * dayShape;
}

export function sampleArrivals(random: Random, ratePerHour: number, minutes: number): number {
  return poisson(random, (ratePerHour * minutes) / 60);
}

/** Service time in minutes, log-normal around the service's default (median). */
export function sampleServiceMinutes(random: Random, service: ServiceCode): number {
  return SERVICES[service].avgServiceMinutes * logNormal(random, SERVICE_TIME_SIGMA);
}
