// Gel loading: volumes that put a target mass of protein in each lane.

export const BUFFER_STRENGTHS = [2, 4, 5, 6];

/** Volume of DTT stock (µL) for a final concentration in the lane. 0 mM means no DTT. */
const dttVolume = ({ finalUl, dttMm = 0, dttStockM }) => (dttMm > 0 ? (finalUl * dttMm) / (dttStockM * 1000) : 0);

/**
 * Why these settings cannot be used, or null.
 * @param {{targetUg:number, finalUl:number, strength:number, dttMm?:number, dttStockM?:number}} o
 */
export function gelProblem(o) {
  if (!(o.targetUg > 0) || !(o.finalUl > 0)) return "Enter a protein amount and a final volume above 0.";
  if (o.dttMm !== undefined && !(o.dttMm >= 0)) return "Enter a final DTT concentration, or 0 for no DTT.";
  if (o.dttMm > 0 && !(o.dttStockM > 0)) return "Enter a DTT stock concentration above 0, or set the final DTT to 0.";
  if (o.finalUl - o.finalUl / o.strength - dttVolume(o) <= 1e-9) {
    return "The loading buffer and DTT leave no room for sample. Use a stronger DTT stock or less DTT.";
  }
  return null;
}

/**
 * @param {number|null} conc   sample concentration, µg/mL
 * @param {Parameters<typeof gelProblem>[0]} o
 * @returns {{sample, buffer, dtt, water, maxUg, status}|null} volumes in µL
 */
export function gelLoading(conc, o) {
  if (!(conc > 0) || !(o.strength > 1) || gelProblem(o)) return null;
  const mgPerMl = conc / 1000; // = µg/µL
  const buffer = o.finalUl / o.strength;
  const dtt = dttVolume(o);
  const room = o.finalUl - buffer - dtt;
  const maxUg = room * mgPerMl;
  const sample = o.targetUg / mgPerMl;
  if (sample > room * (1 + 1e-9)) {
    return { sample: null, buffer, dtt, water: null, maxUg, status: "too-dilute" };
  }
  return { sample, buffer, dtt, water: Math.max(0, room - sample), maxUg, status: "ok" };
}
