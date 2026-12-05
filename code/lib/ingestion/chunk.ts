/**
 * Splits text into overlapping windows of words.
 *
 * English averages about 0.75 words per token, so the defaults (375 words, 40 overlap)
 * give chunks of about 500 tokens with about 50 tokens of overlap.
 * Text that fits in one chunk is kept as is, including its line breaks.
 */
export function chunkText(text: string, maxWords = 375, overlapWords = 40): string[] {
  if (overlapWords >= maxWords) throw new Error("overlapWords must be smaller than maxWords");

  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  if (words.length <= maxWords) return [text.trim()];

  const chunks: string[] = [];
  const step = maxWords - overlapWords;
  for (let start = 0; ; start += step) {
    chunks.push(words.slice(start, start + maxWords).join(" "));
    if (start + maxWords >= words.length) break;
  }
  return chunks;
}
