/**
 * Duplicate detection for imported products - UNIQUE PER CATEGORY.
 *
 * The DB already prevents the same AliExpress itemId twice per user. Sellers
 * also re-list the SAME product under new item ids with a re-worded title or
 * a re-uploaded photo. Inside one category (= the import's category, or its
 * keyword when no category id is used) a product counts as a duplicate when
 *   - its main photo file is the same, or
 *   - its title is the same, or
 *   - its title is almost the same: >= 80% of the meaningful words match AND
 *     every number (model / size / pack count) is identical, so
 *     "Case for iPhone 15" and "Case for iPhone 16" stay two products.
 * The same product in a DIFFERENT category is allowed.
 */

const FILLER = new Set([
  "a",
  "an",
  "the",
  "for",
  "and",
  "or",
  "with",
  "of",
  "to",
  "in",
  "on",
  "new",
  "hot",
  "sale",
  "best",
  "top",
  "free",
  "shipping",
  "high",
  "quality",
  "cheap",
  "original",
  "style",
  "fashion",
  "pcs",
  "pc",
  "piece",
  "set",
  "lot",
  "2022",
  "2023",
  "2024",
  "2025",
  "2026",
]);

/** Category scope key: category id when given, otherwise the normalised keyword. */
export function groupKey(
  keyword?: string | null,
  categoryId?: string | null,
): string {
  if (categoryId) return `cat:${categoryId}`;
  const words = String(keyword ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !FILLER.has(w))
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w))
    .sort();
  return `kw:${words.join(" ")}`;
}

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

type Fuzzy = { words: Set<string>; nums: string };

function fuzzyOf(title?: string | null): Fuzzy | null {
  if (!title) return null;
  const all = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean);
  const words = new Set(all.filter((w) => !FILLER.has(w) && !/\d/.test(w)));
  const nums = all
    .filter((w) => /\d/.test(w) && !FILLER.has(w))
    .sort()
    .join(",");
  return words.size >= 4 ? { words, nums } : null;
}

function similar(a: Fuzzy, b: Fuzzy): boolean {
  if (a.nums !== b.nums) return false; // different model / size / count = different product
  const small = a.words.size <= b.words.size ? a.words : b.words;
  const big = small === a.words ? b.words : a.words;
  if (small.size / big.size < 0.7) return false; // too different in length
  let inter = 0;
  for (const w of small) if (big.has(w)) inter++;
  return inter / (a.words.size + b.words.size - inter) >= 0.8;
}

type Group = { titles: Set<string>; images: Set<string>; fuzzy: Fuzzy[] };
type Item = {
  productId: string;
  productTitle?: string | null;
  productImage?: string | null;
};

export class DuplicateIndex {
  private ids = new Map<string, string>(); // productId -> db id ("" while only in this run)
  private groups = new Map<string, Group>();

  private group(key: string): Group {
    let g = this.groups.get(key);
    if (!g) {
      g = { titles: new Set(), images: new Set(), fuzzy: [] };
      this.groups.set(key, g);
    }
    return g;
  }

  add(p: Item, group: string, dbId = "") {
    this.ids.set(p.productId, dbId);
    const g = this.group(group);
    const t = titleKey(p.productTitle);
    const i = imageKey(p.productImage);
    const f = fuzzyOf(p.productTitle);
    if (t) g.titles.add(t);
    if (i) g.images.add(i);
    if (f) g.fuzzy.push(f);
  }

  /** Same AliExpress item already stored -> its DB id ("" if only seen in this run). */
  existingId(productId: string): string | undefined {
    return this.ids.get(productId);
  }

  /** Different item id but same / near-same product inside the same category. */
  isClone(p: Omit<Item, "productId">, group: string): boolean {
    const g = this.groups.get(group);
    if (!g) return false;
    const t = titleKey(p.productTitle);
    const i = imageKey(p.productImage);
    if ((t && g.titles.has(t)) || (i && g.images.has(i))) return true;
    const f = fuzzyOf(p.productTitle);
    return !!f && g.fuzzy.some((x) => similar(f, x));
  }
}

/** ids of products to delete so that only the oldest copy per category stays. */
export function findDuplicateIds(
  rows: {
    id: string;
    productId: string;
    productTitle: string | null;
    productImage: string | null;
    group: string;
  }[],
): string[] {
  const index = new DuplicateIndex();
  const dupes: string[] = [];
  for (const r of rows) {
    if (index.isClone(r, r.group)) {
      dupes.push(r.id);
      continue;
    }
    index.add(r, r.group, r.id);
  }
  return dupes;
}
