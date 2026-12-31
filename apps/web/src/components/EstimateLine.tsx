// Aufwandsvorschau für KI-Stapelaufträge (ADR-133) – gemeinsam für Kapitel- und FAQ-Stapelübersetzung
/** Aufwandsvorschau (ADR-133): Umfang, grob geschätzte Token und – mit Preisangaben – Kosten vor dem Start eines KI-Stapels */
export function EstimateLine({ estimate, unit }: { estimate: any; unit: string }) {
  if (!estimate) return null;
  const n = (x: number) => x.toLocaleString('de-DE');
  return (
    <p className="small muted estimate">
      Aufwand: {unit} · {n(estimate.characters)} Zeichen · ca. {n(estimate.inputTokens)} Token Eingabe und {n(estimate.outputTokens)} Token Ausgabe
      {estimate.estimatedCost !== null ? ` · geschätzt ${estimate.estimatedCost.toLocaleString('de-DE', { minimumFractionDigits: 2 })} ${estimate.currency}` : ' · Kosten: keine Preise hinterlegt'}
      {' '}(Schätzung)
    </p>
  );
}

/**
 * Tatsächliche Nutzung eines KI-Auftrags (ADR-136) neben der Schätzung beim Start: Token laut Anbieter und – mit Preisangaben –
 * Kosten. Anbieter ohne Token-Angaben zeigen 0.
 */
export function UsageLine({ usage, estimate }: { usage: any; estimate?: any }) {
  if (!usage) return null;
  const n = (x: number) => Number(x ?? 0).toLocaleString('de-DE');
  return (
    <p className="small muted usage">
      Verbrauch: {n(usage.inputTokens)} Token Eingabe und {n(usage.outputTokens)} Token Ausgabe
      {estimate && ` (geschätzt: ${n(estimate.inputTokens)} / ${n(estimate.outputTokens)})`}
      {usage.cost !== null && usage.cost !== undefined ? ` · Kosten ${usage.cost.toLocaleString('de-DE', { minimumFractionDigits: 2 })} ${usage.currency}` : ''}
    </p>
  );
}
