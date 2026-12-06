// Per-model prices in USD per million tokens, used only to estimate spend for the monthly budget guard.
// CONFIGURABLE, NOT AUTHORITATIVE: defaults as of 2026-12-06. Override with
// AI_PRICES_JSON='{"claude-haiku-5-5":{"in":0.1,"out":0.5}}' when prices change; check Anthropic's pricing page.
const DEFAULT_PRICES = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-opus-5-5': { in: 4, out: 20 },
};
const FALLBACK = { in: 4, out: 20 }; // unknown model: assume an expensive one so the guard errs on the safe side

export function loadPrices(env = process.env) {
  let extra = {};
  if (env.AI_PRICES_JSON) {
    try { extra = JSON.parse(env.AI_PRICES_JSON); } catch { extra = {}; }
  }
  return { ...DEFAULT_PRICES, ...extra };
}

/** Estimated cost of one call. Cache reads bill at ~0.1x input and cache writes at ~1.25x (estimates). */
export function estimateUsd(prices, model, usage = {}) {
  const p = prices[model] || FALLBACK;
  const input = (usage.input_tokens || 0) + 1.25 * (usage.cache_creation_input_tokens || 0) + 0.1 * (usage.cache_read_input_tokens || 0);
  return (input * p.in + (usage.output_tokens || 0) * p.out) / 1e6;
}
