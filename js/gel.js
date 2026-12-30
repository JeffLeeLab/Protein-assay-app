// Gel loading: volumes that put a target mass of protein in each lane.

export const BUFFER_STRENGTHS = [2, 4, 5, 6];

/**
 * @param {number|null} conc   sample concentration, µg/mL
 * @param {{targetUg:number, finalUl:number, strength:number}} o
 * @returns {{sample, buffer, water, maxUg, status}|null} volumes in µL
 */
export function gelLoading(conc, { targetUg, finalUl, strength }) {
  if (!(conc > 0) || !(targetUg > 0) || !(finalUl > 0) || !(strength > 1)) return null;
  const mgPerMl = conc / 1000; // = µg/µL
  const buffer = finalUl / strength;
  const room = finalUl - buffer;
  const maxUg = room * mgPerMl;
  const sample = targetUg / mgPerMl;
  if (sample > room * (1 + 1e-9)) {
    return { sample: null, buffer, water: null, maxUg, status: "too-dilute" };
  }
  return { sample, buffer, water: Math.max(0, room - sample), maxUg, status: "ok" };
}
