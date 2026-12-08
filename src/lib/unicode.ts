/**
 * Extracts a single Unicode-safe avatar grapheme/initials using `Intl.Segmenter`
 * so multi-codepoint emojis (e.g. 👨‍👩‍👧‍👦, 🇮🇳) or combining marks never split
 * surrogate pairs or render broken glyphs.
 */
export function getAvatarGrapheme(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'TS';

  const SegmenterCtor =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl
      ? (Intl as unknown as {
          Segmenter: new (
            loc?: string,
            opts?: { granularity: 'grapheme' }
          ) => { segment: (s: string) => Iterable<{ segment: string }> };
        }).Segmenter
      : null;

  const firstGrapheme = (word: string): string => {
    if (!word) return '';
    if (SegmenterCtor) {
      const seg = new SegmenterCtor(undefined, { granularity: 'grapheme' });
      for (const part of seg.segment(word)) {
        return part.segment;
      }
    }
    return Array.from(word)[0] ?? '';
  };

  const words = trimmed.split(/\s+/).filter(Boolean);
  const first = firstGrapheme(words[0] ?? '');
  if (first && /[^\x00-\x7F]/.test(first)) {
    return first;
  }
  if (words.length >= 2) {
    const second = firstGrapheme(words[1] ?? '');
    if (second && !/[^\x00-\x7F]/.test(second)) {
      return (first + second).toUpperCase();
    }
  }
  return first.toUpperCase() || 'TS';
}
