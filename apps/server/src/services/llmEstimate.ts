// Aufwandsvorschau für KI-Stapelaufträge (ADR-133): Zahl der Texte und Zeichen, grob geschätzte Token und – falls Preise
// konfiguriert sind (LLM_PRICE_INPUT_PER_MTOK / LLM_PRICE_OUTPUT_PER_MTOK, wie bei der KI-Nutzung) – geschätzte Kosten.
// Eine Schätzung, keine Abrechnung: Faustregel ~4 Zeichen je Token, je Aufruf ein fester Anteil für Anweisungen und Begriffe.

/** Zeichen je Token (europäische Sprachen, grob) und fester Prompt-Anteil je KI-Aufruf */
const CHARS_PER_TOKEN = 4;
const PROMPT_OVERHEAD_TOKENS = 250;

export function llmPrices() {
  const input = Number(process.env.LLM_PRICE_INPUT_PER_MTOK || 0);
  const output = Number(process.env.LLM_PRICE_OUTPUT_PER_MTOK || 0);
  return input || output ? { input, output, currency: process.env.LLM_PRICE_CURRENCY || 'USD' } : null;
}

/** Schätzung für `calls` KI-Aufrufe über Texte mit insgesamt `characters` Zeichen (Ausgabe etwas länger als die Eingabe) */
export function estimateLlm(calls: number, characters: number, overheadPerCall = PROMPT_OVERHEAD_TOKENS) {
  const sourceTokens = Math.ceil(characters / CHARS_PER_TOKEN);
  const inputTokens = sourceTokens + calls * overheadPerCall;
  const outputTokens = Math.ceil(sourceTokens * 1.2);
  const price = llmPrices();
  const estimatedCost = price ? Math.round(((inputTokens * price.input + outputTokens * price.output) / 1e6) * 100) / 100 : null;
  return { calls, characters, inputTokens, outputTokens, estimatedCost, currency: price?.currency ?? null };
}

/** Tatsächliche Nutzung eines Auftrags (ADR-136): Token laut Anbieter und – mit Preisangaben – Kosten */
export function actualUsage(inputTokens: number, outputTokens: number) {
  const price = llmPrices();
  const cost = price ? Math.round(((inputTokens * price.input + outputTokens * price.output) / 1e6) * 100) / 100 : null;
  return { inputTokens, outputTokens, cost, currency: price?.currency ?? null };
}

/** Token-Summe mehrerer KI-Antworten (fehlende Angaben zählen 0) */
export function addUsage(sum: { inputTokens: number; outputTokens: number }, usage?: { inputTokens?: number; outputTokens?: number }) {
  sum.inputTokens += Number(usage?.inputTokens ?? 0) || 0;
  sum.outputTokens += Number(usage?.outputTokens ?? 0) || 0;
  return sum;
}
