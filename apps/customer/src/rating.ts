/**
 * Which star rating to show for a package.
 *
 * A per-package average from a handful of reviews is noise that hurts at the
 * decision point (30 Nov: Spa showed "3.0 · 1 review"). Until a package has
 * MIN_PACKAGE_REVIEWS of its own, the package page shows Eventana's overall
 * rating instead, labelled as such, and list cards show no stars.
 */
export const MIN_PACKAGE_REVIEWS = 10;

export interface SocialProof {
  packages: Record<string, { avg: number; count: number }>;
  overall: { avg: number; count: number };
}

export function packageRating(
  social: SocialProof | null | undefined,
  packageId: string,
): { avg: number; count: number; overall: boolean } | null {
  if (!social) return null;
  const own = social.packages?.[packageId];
  if (own && own.count >= MIN_PACKAGE_REVIEWS) return { avg: own.avg, count: own.count, overall: false };
  const all = social.overall;
  if (all && all.count > 0) return { avg: all.avg, count: all.count, overall: true };
  return null;
}
