/**
 * Keyword relevance matcher (rule based - no AI, no extra API cost).
 *
 * AliExpress text search is fuzzy: "phone case" can also return smart watches,
 * chargers, etc. This checks every returned title against the keyword:
 *   1. the head noun (last word of the product phrase, e.g. "case") is required
 *   2. the other keyword words must also appear (synonyms / plurals / brand
 *      compounds such as iphone & smartphone for "phone" are understood)
 *   3. accessory words (strap, charger, protector ...) at the START of a title
 *      are rejected unless the keyword itself asked for them
 *   4. optional exclude words
 */

const STOP = new Set([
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
  "cheap",
  "free",
  "shipping",
  "compatible",
  "fits",
]);

const COVERISH = [
  "case",
  "cases",
  "cover",
  "covers",
  "shell",
  "bumper",
  "sleeve",
  "pouch",
  "holster",
  "capa",
  "funda",
];
const PHONEISH = [
  "phone",
  "phones",
  "iphone",
  "smartphone",
  "smartphones",
  "cellphone",
  "mobile",
  "galaxy",
  "samsung",
  "xiaomi",
  "redmi",
  "poco",
  "huawei",
  "honor",
  "oppo",
  "vivo",
  "realme",
  "oneplus",
  "pixel",
  "motorola",
  "moto",
  "nokia",
  "magsafe",
  "tecno",
  "infinix",
];

const SYNONYMS: Record<string, string[]> = {
  case: COVERISH,
  cases: COVERISH,
  cover: COVERISH,
  covers: COVERISH,
  phone: PHONEISH,
  phones: PHONEISH,
  smartphone: PHONEISH,
  mobile: PHONEISH,
  watch: ["watch", "watches", "smartwatch", "smartwatches"],
  smartwatch: ["watch", "watches", "smartwatch", "smartwatches"],
  earbuds: [
    "earbuds",
    "earbud",
    "earphone",
    "earphones",
    "headphone",
    "headphones",
    "tws",
    "buds",
  ],
  earphones: [
    "earbuds",
    "earbud",
    "earphone",
    "earphones",
    "headphone",
    "headphones",
    "tws",
    "buds",
  ],
  headphones: [
    "earbuds",
    "earphone",
    "earphones",
    "headphone",
    "headphones",
    "headset",
    "tws",
  ],
  charger: ["charger", "chargers", "charging", "adapter"],
  cable: ["cable", "cables", "cord", "wire"],
  bag: ["bag", "bags", "backpack", "handbag", "tote", "purse"],
  shoes: ["shoes", "shoe", "sneakers", "sneaker", "boots", "boot"],
  wireless: ["wireless", "bluetooth", "tws", "cordless"],
  bluetooth: ["bluetooth", "wireless", "tws"],
  lamp: ["lamp", "lamps", "light", "lights", "lighting"],
};

/** Words that make a title an accessory of something else when they LEAD the title. */
const ACCESSORY_WORDS = [
  "strap",
  "straps",
  "band",
  "bands",
  "case",
  "cases",
  "cover",
  "covers",
  "protector",
  "protectors",
  "film",
  "charger",
  "chargers",
  "cable",
  "cables",
  "holder",
  "holders",
  "stand",
  "sticker",
  "stickers",
  "skin",
  "skins",
  "bracelet",
  "adapter",
  "dock",
  "mount",
];

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

function tokenMatches(
  token: string,
  titleWords: string[],
  titleText: string,
): boolean {
  const variants = SYNONYMS[token] ?? [token];
  for (const v of variants) {
    for (const w of titleWords) {
      if (w === v || w === v + "s" || w === v + "es" || v === w + "s")
        return true;
      // compound words (iphone / smartphone for "phone"); only for longer tokens
      // so "case" never matches suitcase / staircase.
      if (v.length >= 5 && (w.startsWith(v) || w.endsWith(v))) return true;
    }
  }
  // multi-word keyword tokens such as model numbers ("15", "pro")
  return /^\d+$/.test(token) ?
      new RegExp(`(^|\\s)${token}(\\s|$)`).test(titleText)
    : false;
}

export type RelevanceOptions = {
  strict?: boolean; // default true
  excludeKeywords?: string[];
};

export type Relevance = {
  ok: boolean;
  reason?: "relevance" | "excluded" | "accessory";
};

export function buildRelevanceMatcher(
  keyword: string | undefined,
  opts: RelevanceOptions = {},
) {
  const strict = opts.strict !== false;
  const exclude = (opts.excludeKeywords ?? [])
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const kw = (keyword ?? "").trim().toLowerCase();

  // split "case for iphone 15" -> phrase "case", qualifiers "iphone 15"
  const [phrase, ...qual] = kw.split(/\s+(?:for|compatible with|fits)\s+/);
  const phraseTokens = words(phrase).filter((t) => !STOP.has(t));
  const qualTokens = words(qual.join(" ")).filter((t) => !STOP.has(t));
  const head = phraseTokens[phraseTokens.length - 1];
  const others = [...phraseTokens.slice(0, -1), ...qualTokens];
  const requiredOthers =
    others.length <= 2 ? others.length : Math.ceil(others.length * 0.6);
  const queryWords = new Set(
    words(kw).flatMap((t) => [t, ...(SYNONYMS[t] ?? [])]),
  );
  const guardWords = ACCESSORY_WORDS.filter(
    (w) => !queryWords.has(w) && !queryWords.has(w.replace(/s$/, "")),
  );

  return (title: string | null | undefined): Relevance => {
    const t = (title ?? "").toLowerCase();
    if (!kw || !head) return { ok: true };
    const tw = words(t);
    const text = tw.join(" ");

    if (exclude.some((e) => text.includes(e)))
      return { ok: false, reason: "excluded" };

    if (!tokenMatches(head, tw, text))
      return { ok: false, reason: "relevance" };

    if (strict && others.length) {
      const hit = others.filter((o) => tokenMatches(o, tw, text)).length;
      if (hit < requiredOthers) return { ok: false, reason: "relevance" };
    }

    // "Strap for Apple Watch" must not pass for the keyword "smart watch"
    if (strict && tw.slice(0, 4).some((w) => guardWords.includes(w))) {
      return { ok: false, reason: "accessory" };
    }
    return { ok: true };
  };
}
