import { MAX_STATS_MONTHS } from './limits'
import {
  getMonthlyCategorySpending,
  MonthlySpendingExpense,
} from './monthly-spending'
import { expenseFormSchema } from './schemas'
import { getSpendingOverTime } from './totals'

describe('datas que a despesa aceita', () => {
  const issues = (expenseDate: string, recurrenceRule = 'NONE') => {
    const result = expenseFormSchema.safeParse({
      expenseDate,
      title: 'Aluguel',
      amount: 1000,
      paidBy: 'a',
      paidFor: [{ participant: 'a', shares: 100 }],
      saveDefaultSplittingOptions: false,
      isReimbursement: false,
      recurrenceRule,
    })
    return result.success ? [] : result.error.issues.map((i) => i.message)
  }
  const yearsAgo = (years: number) => {
    const date = new Date()
    date.setUTCFullYear(date.getUTCFullYear() - years)
    return date.toISOString().slice(0, 10)
  }

  it('aceita as datas de sempre, com e sem repetição', () => {
    expect(issues('2026-12-22')).toEqual([])
    expect(issues('1999-05-10')).toEqual([])
    expect(issues('2027-01-31', 'MONTHLY')).toEqual([])
    expect(issues(yearsAgo(9), 'DAILY')).toEqual([])
  })

  it('recusa o ano digitado errado', () => {
    expect(issues('0026-12-22')).toEqual(['dateOutOfRange'])
    expect(issues('2206-12-22')).toEqual(['dateOutOfRange'])
  })

  it('recusa repetição que começa há mais de 10 anos', () => {
    expect(issues(yearsAgo(11), 'DAILY')).toEqual(['recurrenceTooOld'])
  })
})

describe('meses das estatísticas', () => {
  const expense = (date: string, amount: number) =>
    ({
      amount,
      category: null,
      expenseDate: new Date(date),
      isReimbursement: false,
    }) as MonthlySpendingExpense

  it('termina com data final que não é data', () => {
    expect(
      getMonthlyCategorySpending([expense('2026-01-10', 100)], { to: 'x' })
        .months,
    ).toEqual([])
  })

  it('fica nos meses mais recentes quando o intervalo é grande demais', () => {
    const expenses = [expense('0026-01-10', 100), expense('2026-01-10', 200)]
    const { months } = getMonthlyCategorySpending(expenses, {
      now: new Date('2026-02-10'),
    })
    expect(months).toHaveLength(MAX_STATS_MONTHS)
    expect(months.at(-1)?.key).toBe('2026-02')
    expect(months.at(-2)?.expenseAmount).toBe(200)

    const overTime = getSpendingOverTime(expenses as never)
    expect(overTime).toHaveLength(MAX_STATS_MONTHS)
    expect(overTime.at(-1)).toEqual({ month: '2026-01', total: 200 })
  })
})
