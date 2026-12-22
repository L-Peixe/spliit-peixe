// Limites do fork: o que uma leitura pode criar e que datas o servidor aceita.
import * as z from 'zod'

/** Mais que um ano de uma despesa diária parada; o resto sai nas próximas leituras. */
export const MAX_RECURRING_PER_READ = 400

export type RecurringBudget = { remaining: number }

export const recurringBudget = (): RecurringBudget => ({
  remaining: MAX_RECURRING_PER_READ,
})

/** Repetição que começa antes disso é erro de digitação (o ano "0026"). */
const RECURRENCE_MAX_YEARS = 10

export const EXPENSE_DATE_MIN = new Date('1900-01-01')
export const EXPENSE_DATE_MAX = new Date('2100-12-31')

/** Meses que um gráfico mostra: 100 anos. */
export const MAX_STATS_MONTHS = 1200

export function oldestRecurrenceStart(now = new Date()): Date {
  return new Date(
    Date.UTC(
      now.getUTCFullYear() - RECURRENCE_MAX_YEARS,
      now.getUTCMonth(),
      now.getUTCDate(),
    ),
  )
}

/** O `YYYY-MM-DD` que o campo de data manda. */
export const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
