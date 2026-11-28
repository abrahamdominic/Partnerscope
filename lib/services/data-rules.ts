/**
 * Small, pure rules shared by the DefiLlama catalog sync and scoring.
 * Keeping them here makes the "no invented values" policy testable.
 */

export interface RankableStablecoin {
  id: string | number;
  usdValue: number | null;
}

/**
 * Stablecoin selection may only rank by a sourced USD value. Peg-unit
 * circulating amounts are not comparable with USD and nulls always sort last.
 */
export function compareStablecoinsByUsdValue(a: RankableStablecoin, b: RankableStablecoin): number {
  const av = a.usdValue !== null && Number.isFinite(a.usdValue) ? a.usdValue : null;
  const bv = b.usdValue !== null && Number.isFinite(b.usdValue) ? b.usdValue : null;
  if (av === null && bv === null) return String(a.id).localeCompare(String(b.id));
  if (av === null) return 1;
  if (bv === null) return -1;
  if (av !== bv) return bv - av;
  return String(a.id).localeCompare(String(b.id));
}

function normalizedIdentity(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  // DefiLlama uses composite ids such as `chain#ethereum` and `parent#...`
  // for rows that are not the catalog protocol with the same slug.
  if (!text || text.includes("#")) return null;
  return text;
}

/** Fees/DEX rows attach only to the exact catalog protocol id. */
export function sameDefiLlamaIdentity(catalogId: string | null | undefined, overviewId: string | null | undefined): boolean {
  const catalog = normalizedIdentity(catalogId);
  const overview = normalizedIdentity(overviewId);
  return catalog !== null && overview !== null && catalog === overview;
}

/** An absent or literal "unknown" methodology is not supplied evidence. */
export function suppliedMethodologyUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "unknown") return null;
  return trimmed;
}
