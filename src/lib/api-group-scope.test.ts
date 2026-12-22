import {
  deleteExpense,
  getExpense,
  getGroupExpenses,
  updateExpense,
  updateGroup,
} from './api'
import { MAX_RECURRING_PER_READ, recurringBudget } from './limits'
import { prisma } from './prisma'
import { ExpenseFormValues, GroupFormValues } from './schemas'

jest.mock('./prisma', () => ({
  prisma: {
    $transaction: jest.fn(),
    activity: { create: jest.fn() },
    expense: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    expensePaidFor: { findMany: jest.fn() },
    group: { findUnique: jest.fn(), update: jest.fn() },
    recurringExpenseLink: { findMany: jest.fn() },
  },
}))

let mockIdCount = 0
jest.mock('./random', () => ({
  randomId: () => `random-id-${++mockIdCount}`,
}))

beforeEach(() => jest.clearAllMocks())

describe('repetições de um grupo', () => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000)

  function link(id: string, nextExpenseDate: Date) {
    return {
      id,
      groupId: 'group-1',
      nextExpenseDate,
      nextExpenseCreatedAt: null,
      anchorDay: null,
      currentFrameExpense: {
        id: `expense-${id}`,
        groupId: 'group-1',
        title: 'Café',
        amount: 500,
        recurrenceRule: 'DAILY',
        expenseDate: nextExpenseDate,
        paidFor: [],
        documents: [],
      },
    }
  }

  async function read(
    links: ReturnType<typeof link>[],
    budget = recurringBudget(),
  ) {
    const create = jest.fn(async ({ data }) => ({
      ...links[0].currentFrameExpense,
      ...data,
      documents: [],
      paidFor: [],
      createdAt: new Date(),
    }))
    jest
      .mocked(prisma.recurringExpenseLink.findMany)
      .mockResolvedValue(links as never)
    jest.mocked(prisma.$transaction).mockImplementation((async (
      callback: (tx: unknown) => unknown,
    ) =>
      callback({
        expense: { create },
        recurringExpenseLink: { update: jest.fn() },
      })) as never)
    jest.mocked(prisma.expense.findMany).mockResolvedValue([])
    await getGroupExpenses('group-1', { recurringBudget: budget })
    return create
  }

  it('só olha as do grupo que foi aberto', async () => {
    await read([])
    const { where } = jest.mocked(prisma.recurringExpenseLink.findMany).mock
      .calls[0][0]!
    expect(where).toMatchObject({ groupId: 'group-1' })
  })

  it('põe em dia um ano de atraso numa leitura', async () => {
    const create = await read([link('a', daysAgo(364.5))])
    expect(create).toHaveBeenCalledTimes(365)
  })

  it('para no teto da leitura, somando todas as séries', async () => {
    const create = await read([
      link('a', daysAgo(299.5)),
      link('b', daysAgo(3000)),
    ])
    expect(create).toHaveBeenCalledTimes(MAX_RECURRING_PER_READ)
  })

  it('grupos lidos num pedido só dividem o mesmo teto', async () => {
    const budget = recurringBudget()
    const first = await read([link('a', daysAgo(299.5))], budget)
    const second = await read([link('b', daysAgo(299.5))], budget)
    const third = await read([link('c', daysAgo(299.5))], budget)
    expect(first).toHaveBeenCalledTimes(300)
    expect(second).toHaveBeenCalledTimes(MAX_RECURRING_PER_READ - 300)
    expect(third).not.toHaveBeenCalled()
  })
})

describe('despesa buscada pelo grupo', () => {
  const values = {
    expenseDate: new Date('2026-12-01'),
    title: 'Mercado',
    category: 0,
    amount: 1000,
    paidBy: 'ana',
    paidFor: [{ participant: 'ana', shares: 100 }],
    splitMode: 'EVENLY',
    isReimbursement: false,
    documents: [],
    recurrenceRule: 'NONE',
  } as unknown as ExpenseFormValues

  it('lê com o id do grupo junto', async () => {
    await getExpense('group-1', 'expense-1')
    expect(
      jest.mocked(prisma.expense.findUnique).mock.calls[0][0].where,
    ).toEqual({ id: 'expense-1', groupId: 'group-1' })
  })

  it('não apaga nem registra atividade quando ela não é do grupo', async () => {
    jest.mocked(prisma.expense.findUnique).mockResolvedValue(null)
    await expect(deleteExpense('group-1', 'expense-9')).rejects.toThrow()
    expect(prisma.expense.delete).not.toHaveBeenCalled()
    expect(prisma.activity.create).not.toHaveBeenCalled()
  })

  it('mantém o documento que já é da despesa e cria os novos com outro id', async () => {
    jest.mocked(prisma.group.findUnique).mockResolvedValue({
      id: 'group-1',
      participants: [{ id: 'ana' }],
    } as never)
    jest.mocked(prisma.expense.findUnique).mockResolvedValue({
      id: 'expense-1',
      expenseDate: values.expenseDate,
      recurrenceRule: 'NONE',
      recurringExpenseLink: null,
      paidFor: [],
      documents: [{ id: 'doc-1' }, { id: 'doc-2' }],
    } as never)
    const doc = (id: string) => ({
      id,
      url: 'https://x.test/a.jpg',
      width: 1,
      height: 1,
    })

    await updateExpense('group-1', 'expense-1', {
      ...values,
      documents: [doc('doc-1'), doc('doc-novo')],
    })

    const { documents } = jest.mocked(prisma.expense.update).mock.calls[0][0]
      .data as any
    expect(documents.connectOrCreate).toBeUndefined()
    expect(documents.createMany.data).toEqual([
      { ...doc('x'), id: expect.stringMatching(/^random-id-/) },
    ])
    expect(documents.deleteMany).toEqual([{ id: 'doc-2' }])
  })
})

describe('tirar participante do grupo', () => {
  const save = (names: string[]) => {
    jest.mocked(prisma.group.findUnique).mockResolvedValue({
      id: 'group-1',
      name: 'Casa',
      participants: [
        { id: 'ana', name: 'Ana', defaultShares: 100 },
        { id: 'beto', name: 'Beto', defaultShares: 100 },
        { id: 'caio', name: 'Caio', defaultShares: 100 },
      ],
    } as never)
    jest
      .mocked(prisma.expense.findMany)
      .mockResolvedValue([{ paidById: 'ana' }] as never)
    jest
      .mocked(prisma.expensePaidFor.findMany)
      .mockResolvedValue([{ participantId: 'beto' }] as never)
    return updateGroup('group-1', {
      name: 'Casa',
      participants: names.map((id) => ({ id, name: id, defaultShares: 100 })),
    } as unknown as GroupFormValues)
  }

  it('recusa quem pagou ou participa de uma despesa', async () => {
    await expect(save(['beto', 'caio'])).rejects.toThrow()
    await expect(save(['ana', 'caio'])).rejects.toThrow()
    expect(prisma.group.update).not.toHaveBeenCalled()
  })

  it('tira quem não tem despesa', async () => {
    await save(['ana', 'beto'])
    const { data } = jest.mocked(prisma.group.update).mock.calls[0][0]
    expect((data.participants as any).deleteMany).toEqual({
      id: { in: ['caio'] },
    })
  })
})
