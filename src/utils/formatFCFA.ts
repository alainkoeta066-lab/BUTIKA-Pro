export function formatFCFA(amount: number): string {
  const val = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${new Intl.NumberFormat('fr-FR').format(val)} F CFA`;
}
