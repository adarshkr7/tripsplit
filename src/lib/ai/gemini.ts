/**
 * Returns live Gemini candidate models in priority order, honoring optional `GEMINI_MODEL` override.
 */
export function getGeminiCandidateModels(): string[] {
  const override = process.env.GEMINI_MODEL?.trim();
  const defaults = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];
  if (!override) return defaults;
  return [override, ...defaults.filter((m) => m !== override)];
}
