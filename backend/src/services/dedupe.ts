/**
 * Duplicate detection for imported products.
 *
 * The DB already prevents the same AliExpress itemId twice per user, but sellers
 * re-list the SAME product under new item ids. Those clones share the same
 * product photo file and/or an identical title, so we compare:
 *   - image key  : file id of the main image (stable across clones)
 *   - title key  : lower-case letters/digits of the title (min. 15 chars)
 */

export function imageKey(url?: string | null): string | null {
  if (!url) return null;
  const clean = String(url).split("?")[0];
  const file = clean.substring(clean.lastIndexOf("/") + 1);
  const key = file
    .split(".")[0]
    .replace(/_\d+x\d+.*$/i, "")
    .toLowerCase();
  return key.length >= 12 ? key : null; // too short = not a unique image id
}

export function titleKey(title?: string | null): string | null {
  if (!title) return null;
  const key = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
  return key.length >= 15 ? key : null;
}

export class DuplicateIndex {
  private ids = new Map<string, string>(); // productId -> db id ("" while only in this run)
  private titles = new Set<string>();
  private images = new Set<string>();

  add(
    p: {
      productId: string;
      productTitle?: string | null;
      productImage?: string | null;
    },
    dbId = "",
  ) {
    this.ids.set(p.productId, dbId);
    const t = titleKey(p.productTitle);
    const i = imageKey(p.productImage);
    if (t) this.titles.add(t);
    if (i) this.images.add(i);
  }

  /** Same AliExpress item already stored -> returns its DB id ("" if only seen in this run). */
  existingId(productId: string): string | undefined {
    return this.ids.get(productId);
  }

  /** Different item id but same title or same photo as something we already have. */
  isClone(p: {
    productTitle?: string | null;
    productImage?: string | null;
  }): boolean {
    const t = titleKey(p.productTitle);
    const i = imageKey(p.productImage);
    return (!!t && this.titles.has(t)) || (!!i && this.images.has(i));
  }
}

/** ids of products to delete so that only the oldest copy of each product stays. */
export function findDuplicateIds(
  rows: {
    id: string;
    productId: string;
    productTitle: string | null;
    productImage: string | null;
  }[],
): string[] {
  const seenTitles = new Set<string>();
  const seenImages = new Set<string>();
  const dupes: string[] = [];
  for (const r of rows) {
    const t = titleKey(r.productTitle);
    const i = imageKey(r.productImage);
    if ((t && seenTitles.has(t)) || (i && seenImages.has(i))) {
      dupes.push(r.id);
      continue;
    }
    if (t) seenTitles.add(t);
    if (i) seenImages.add(i);
  }
  return dupes;
}
