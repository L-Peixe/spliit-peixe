import { nextRecurringDate } from './recurrence'
import { legacyAnchorDay } from './recurrence-anchor'

const date = (text: string) => new Date(`${text}T00:00:00Z`)

describe('dia de uma série mensal antiga', () => {
  it.each([
    // a próxima é a sequência da despesa: vale o dia dela, mesmo cortado
    ['2026-11-15', '2026-12-15', 15, '2027-01-15'],
    ['2025-01-29', '2025-02-28', 29, '2025-03-29'],
    ['2025-01-30', '2025-02-28', 30, '2025-03-30'],
    ['2025-01-31', '2025-02-28', 31, '2025-03-31'],
    ['2024-01-31', '2024-02-29', 31, '2024-03-31'],
    ['2026-03-31', '2026-04-30', 31, '2026-05-31'],
    // a data da despesa foi editada: vale o dia da próxima
    ['2026-11-28', '2027-01-01', 1, '2027-02-01'],
    ['2026-12-28', '2027-01-01', 1, '2027-02-01'],
    ['2026-12-05', '2027-01-31', 31, '2027-02-28'],
    ['2026-12-31', '2027-01-29', 29, '2027-02-28'],
  ])('%s com próxima em %s: dia %i', (expense, next, anchor, after) => {
    expect(legacyAnchorDay(date(expense), date(next))).toBe(anchor)
    expect(nextRecurringDate('MONTHLY', date(next), anchor)).toEqual(
      date(after),
    )
  })
})
