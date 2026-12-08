/**
 * Pure, zero-network keyword/regex category auto-guess for expense titles.
 *
 * Maps common travel terms to the six TripSplit categories. Stops immediately
 * once the user manually selects a category (the caller is responsible for
 * disabling auto-guess after a manual pick).
 *
 * Categories: stay | food | transport | activities | shopping | other
 *
 * 100% pure TypeScript -- zero imports from React/Next/Supabase.
 */

export type GuessCategory = 'stay' | 'food' | 'transport' | 'activities' | 'shopping' | 'other';

interface CategoryRule {
  category: GuessCategory;
  // Whole-word / substring patterns matched case-insensitively against the title.
  patterns: RegExp[];
}

const RULES: CategoryRule[] = [
  {
    category: 'stay',
    patterns: [
      /\bhotel\b/, /\bzostel\b/, /\bhostel\b/, /\bairbnb\b/, /\bresort\b/, /\blodge\b/,
      /\bguest.?house\b/, /\bbnb\b/, /\bstay\b/, /\bcheck.?in\b/, /\bnight\b/
    ],
  },
  {
    category: 'food',
    patterns: [
      /\bthali\b/, /\bdinner\b/, /\blunch\b/, /\bchai\b/, /\bcafe\b/, /\brestaurant\b/,
      /\bmeal\b/, /\bfood\b/, /\bsnack\b/, /\bsweets?\b/, /\bchole\b/, /\bbhature\b/,
      /\b\d+\s*(thali|paratha|dosa|idli|biryani)\b/i
    ],
  },
  {
    category: 'transport',
    patterns: [
      /\bcab\b/, /\buber\b/, /\bola\b/, /\bauto\b/, /\brickshaw\b/, /\btrain\b/, /\bflight\b/,
      /\bpetrol\b/, /\bdiesel\b/, /\bfuel\b/, /\bscooter\b/, /\bmetro\b/, /\bbus\b/, /\bcab fare\b/
    ],
  },
  {
    category: 'activities',
    patterns: [
      /\bfort\b/, /\bboat\b/, /\bticket\b/, /\bsafari\b/, /\bmuseum\b/, /\btemple\b/,
      /\bpalace\b/, /\bmonument\b/, /\bentry\b/, /\bguide\b/, /\bride\b/, /\bpark\b/, /\blake\b/
    ],
  },
  {
    category: 'shopping',
    patterns: [
      /\bsouvenir\b/, /\bmarket\b/, /\bbazaar\b/, /\bshopping\b/, /\bmall\b/, /\bgift\b/, /\bcraft\b/
    ],
  },
];

/**
 * Normalizes a title for matching: lowercase, collapses whitespace, replaces
 * common separators with spaces so punctuation doesn't break word boundaries.
 */
function normalize(title: string): string {
  return title
    .toLowerCase()
    .replace(/[_\-/\\]+/g, ' ')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Auto-guesses the category for an expense title.
 *
 * Returns `null` when no rule matches (caller leaves the current category
 * untouched / falls back to `other`). Rules are evaluated in order; the first
 * matching category wins, so more specific categories should be listed first.
 *
 * Stops immediately once the user manually picks a category: the caller
 * should not re-invoke this after a manual category pill selection.
 */
export function guessCategory(title: string): GuessCategory | null {
  if (!title || !title.trim()) return null;

  const text = normalize(title);

  for (const rule of RULES) {
    for (const pattern of rule.patterns) {
      if (pattern.test(text)) {
        return rule.category;
      }
    }
  }

  return null;
}

/**
 * Human-readable label for a category (UI use only).
 */
export function categoryLabel(category: GuessCategory | 'other'): string {
  const labels: Record<GuessCategory, string> = {
    stay: 'Stay',
    food: 'Food',
    transport: 'Transport',
    activities: 'Activities',
    shopping: 'Shopping',
    other: 'Other',
  };
  return labels[category];
}
