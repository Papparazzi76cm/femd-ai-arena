// The special local-to-national workflow is exclusive to the Memorial brand.
// Explicit brand associations take precedence over a historical event title.
type Competition = { title: string; brand_id?: string | null };
type BrandIdentity = { id: string; slug: string };
export function isMemorialCompetition(event: Competition, brands: readonly BrandIdentity[]): boolean {
  if (event.brand_id) return brands.some(brand => brand.id === event.brand_id && brand.slug === 'memorial-cd-victoria');
  const title = event.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /\bmemorial\s+(?:cd\s+victoria|santiago\s+alvarez)\b/.test(title);
}
