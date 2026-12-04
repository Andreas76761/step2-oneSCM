// Aufwandsvorschau für KI-Stapelaufträge (ADR-087) – gemeinsam für Kapitel- und FAQ-Stapelübersetzung
/** Aufwandsvorschau (ADR-087): Umfang, grob geschätzte Token und – mit Preisangaben – Kosten vor dem Start eines KI-Stapels */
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
