import { RecurrenceRule, SplitMode } from '@/generated/prisma/browser'
import Decimal from 'decimal.js'
import {
  EXPENSE_DATE_MAX,
  EXPENSE_DATE_MIN,
  oldestRecurrenceStart,
} from './limits'
import { parseNumberBR } from './number-br'

import * as z from 'zod'

export const GROUP_INFORMATION_MAX = 10_000
export const EXPENSE_NOTES_MAX = 5_000

export const groupFormSchema = z
  .object({
    name: z.string().min(2, 'min2').max(50, 'max50'),
    information: z.string().max(GROUP_INFORMATION_MAX, 'max10000').optional(),
    currency: z.string().min(1, 'min1').max(5, 'max5'),
    currencyCode: z.union([z.string().length(3).nullish(), z.literal('')]), // ISO-4217 currency code
    participants: z
      .array(
        z.object({
          id: z.string().max(64).optional(),
          name: z.string().min(2, 'min2').max(50, 'max50'),
          // Same unit as ExpensePaidFor.shares: the form types 25 (%) or 1
          // (part), the schema stores ×100.
          defaultShares: z
            .union([z.number(), z.string()])
            .default(100)
            .transform((value, ctx) => {
              if (typeof value === 'number') return value
              const parsed = parseNumberBR(value)
              if (!parsed.ok) {
                ctx.addIssue({ code: 'custom', message: parsed.error })
                return 0
              }
              return Math.round(parsed.value * 100)
            }),
        }),
      )
      .min(1)
      .max(100),
    defaultSplitMode: z
      .enum(['EVENLY', 'BY_PERCENTAGE', 'BY_SHARES'])
      .default('EVENLY'),
  })
  .superRefine(({ participants, defaultSplitMode }, ctx) => {
    if (defaultSplitMode === 'BY_PERCENTAGE') {
      const sum = participants.reduce((sum, p) => sum + p.defaultShares, 0)
      if (sum !== 10000) {
        ctx.addIssue({
          code: 'custom',
          message: 'percentageSum',
          path: ['participants'],
        })
      }
    }
    if (
      (defaultSplitMode === 'BY_SHARES' &&
        participants.some((p) => p.defaultShares <= 0)) ||
      (defaultSplitMode === 'BY_PERCENTAGE' &&
        participants.some((p) => p.defaultShares < 0))
    ) {
      ctx.addIssue({ code: 'custom', message: 'noZeroShares' })
    }
    participants.forEach((participant, i) => {
      participants.slice(0, i).forEach((otherParticipant) => {
        if (otherParticipant.name === participant.name) {
          ctx.addIssue({
            code: 'custom',
            message: 'duplicateParticipantName',
            path: ['participants', i, 'name'],
          })
        }
      })
    })
  })

  .transform((group) =>
    group.defaultSplitMode === 'EVENLY'
      ? {
          ...group,
          participants: group.participants.map((p) => ({
            ...p,
            defaultShares: 100,
          })),
        }
      : group,
  )

export type GroupFormValues = z.output<typeof groupFormSchema>
export type GroupFormInput = z.input<typeof groupFormSchema>

const inputCoercedToNumber = z.union([
  z.number(),
  z.string().transform((value, ctx) => {
    const valueAsNumber = Number(value)
    if (Number.isNaN(valueAsNumber))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'invalidNumber',
      })
    return valueAsNumber
  }),
])

export const expenseFormSchema = z
  .object({
    expenseDate: z.coerce
      .date()
      .min(EXPENSE_DATE_MIN, 'dateOutOfRange')
      .max(EXPENSE_DATE_MAX, 'dateOutOfRange'),
    title: z
      .string({
        error: (issue) =>
          issue.input === undefined ? 'titleRequired' : undefined,
      })
      .min(2, 'min2')
      .max(200, 'max200'),
    category: z.coerce.number().default(0),
    amount: z
      .union([z.number(), z.string()], {
        error: (issue) =>
          issue.input === undefined ? 'amountRequired' : undefined,
      })
      // Outside the union: an issue raised inside one of its branches is
      // reported as a generic "Invalid input".
      .transform((value, ctx) => {
        if (typeof value === 'number') return value
        if (value.trim() === '') {
          ctx.addIssue({ code: 'custom', message: 'amountRequired' })
          return z.NEVER
        }
        const parsed = parseNumberBR(value)
        if (!parsed.ok) {
          ctx.addIssue({ code: 'custom', message: parsed.error })
          return z.NEVER
        }
        return parsed.value
      })
      .refine((amount) => amount != 0, 'amountNotZero')
      .refine((amount) => amount <= 10_000_000_00, 'amountTenMillion'),
    originalAmount: z
      .union([
        z.literal('').transform(() => undefined),
        inputCoercedToNumber
          .refine((amount) => amount != 0, 'amountNotZero')
          .refine((amount) => amount <= 10_000_000_00, 'amountTenMillion'),
      ])
      .optional(),
    originalCurrency: z.union([z.string().length(3).nullish(), z.literal('')]),
    conversionRate: z
      .union([
        z.literal('').transform(() => undefined),
        inputCoercedToNumber.refine((amount) => amount > 0, 'ratePositive'),
      ])
      .optional(),
    paidBy: z.string({
      error: (issue) =>
        issue.input === undefined ? 'paidByRequired' : undefined,
    }),
    paidFor: z
      .array(
        z.object({
          participant: z.string().max(64),
          originalAmount: z.string().optional(), // For converting shares by amounts in original currency, not saved.
          shares: z.union([z.number(), z.string()]).transform((value, ctx) => {
            // Empty counts as zero, reported by noZeroShares below.
            if (typeof value === 'number' || value.trim() === '') return value
            const parsed = parseNumberBR(value)
            if (!parsed.ok) {
              ctx.addIssue({ code: 'custom', message: parsed.error })
              return value
            }
            // With a decimal dot, so the rest of the schema and the server
            // read it with Number() as before.
            return String(parsed.value)
          }),
        }),
      )
      .min(1, 'paidForMin1')
      .max(100)
      .superRefine((paidFor, ctx) => {
        for (const { shares } of paidFor) {
          const shareNumber = Number(shares)
          if (shareNumber <= 0) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'noZeroShares',
            })
          }
        }
      }),
    splitMode: z.enum(SplitMode).default('EVENLY'),
    saveDefaultSplittingOptions: z.boolean(),
    isReimbursement: z.boolean(),
    documents: z
      .array(
        z.object({
          id: z.string().max(64),
          url: z.string().url().max(2000),
          width: z.number().int().min(1),
          height: z.number().int().min(1),
        }),
      )
      .max(100)
      .default([]),
    notes: z.string().max(EXPENSE_NOTES_MAX, 'max5000').optional(),
    recurrenceRule: z.enum(RecurrenceRule).default('NONE'),
    // Parcelado (ADR-011): only when creating; the amount is the total.
    installmentCount: z.number().int().min(2).max(24).optional(),
  })
  .superRefine((expense, ctx) => {
    if (
      expense.recurrenceRule !== 'NONE' &&
      expense.expenseDate < oldestRecurrenceStart()
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'recurrenceTooOld',
        path: ['expenseDate'],
      })
    }
    if (expense.installmentCount) {
      const issue = (message: string) =>
        ctx.addIssue({ code: 'custom', message, path: ['installmentCount'] })
      if (expense.recurrenceRule !== 'NONE') issue('installmentsWithRecurrence')
      if (expense.splitMode === 'BY_AMOUNT') issue('installmentsByAmount')
      // In the form's units (reais); the server gets cents and passes.
      if (Math.round(expense.amount * 100) < expense.installmentCount)
        issue('installmentTooSmall')
    }
    switch (expense.splitMode) {
      case 'EVENLY':
        break // noop
      case 'BY_SHARES':
        break // noop
      case 'BY_AMOUNT': {
        const sum = expense.paidFor.reduce((sum, { shares }) => {
          // Same normalisation as the share itself above. An emptied or
          // half-typed input is reported as an invalid share on its own; it
          // must not make the sum of the others throw.
          const value = String(shares).replace(/,/g, '.').trim()
          return value === '' || Number.isNaN(Number(value))
            ? sum
            : sum.add(value)
        }, new Decimal(0))
        if (!sum.equals(new Decimal(expense.amount))) {
          // The message names the sum and how far off it is. Issue params do
          // not survive the form resolver, so the expense form computes those
          // values itself and hands them to the message.
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'amountSum',
            path: ['paidFor'],
          })
        }
        break
      }
      case 'BY_PERCENTAGE': {
        const sum = expense.paidFor.reduce(
          (sum, { shares }) =>
            sum +
            (typeof shares === 'string'
              ? Math.round(Number(shares) * 100)
              : Number(shares)),
          0,
        )
        if (sum !== 10000) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'percentageSum',
            path: ['paidFor'],
          })
        }
        break
      }
    }
  })
  .transform((expense) => {
    // Format the share split as a number (if from form submission)
    return {
      ...expense,
      paidFor: expense.paidFor.map((paidFor) => {
        const shares = paidFor.shares
        if (typeof shares === 'string' && expense.splitMode !== 'BY_AMOUNT') {
          // For splitting not by amount, preserve the previous behaviour of multiplying the share by 100
          return {
            ...paidFor,
            shares: Math.round(Number(shares) * 100),
          }
        }
        // Otherwise, no need as the number will have been formatted according to currency.
        return {
          ...paidFor,
          shares: Number(shares),
        }
      }),
    }
  })

export type ExpenseFormValues = z.output<typeof expenseFormSchema>
// Raw form input type (before zod transforms/coercions). react-hook-form
// operates on these values; the resolver produces ExpenseFormValues on submit.
export type ExpenseFormInput = z.input<typeof expenseFormSchema>
