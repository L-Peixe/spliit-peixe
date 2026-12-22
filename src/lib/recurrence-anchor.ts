import { nextRecurringDate } from './recurrence'

/**
 * Dia do mês de uma série mensal criada antes de o dia ser guardado (`anchorDay`).
 *
 * Vale o dia da despesa, se a próxima é mesmo a sequência dela: 31/01 → 28/02 guarda o 31.
 * Se não é, a data da despesa foi editada depois, e quem sabe o dia da série é a próxima.
 */
export function legacyAnchorDay(expenseDate: Date, nextExpenseDate: Date) {
  const day = (date: Date) => date.toISOString().slice(0, 10)
  const follows =
    day(nextRecurringDate('MONTHLY', expenseDate)) === day(nextExpenseDate)
  return (follows ? expenseDate : nextExpenseDate).getUTCDate()
}
