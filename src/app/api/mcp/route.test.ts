/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Prisma } from '@prisma/client'

const getMcpSession = vi.hoisted(() => vi.fn())
const getSnapshot = vi.hoisted(() => vi.fn())
const searchTransactions = vi.hoisted(() => vi.fn())
const findRecurring = vi.hoisted(() => vi.fn())

vi.mock('@/lib/auth', () => ({ auth: { api: { getMcpSession } } }))
vi.mock('@/lib/prisma', () => ({ db: { recurringExpense: { findMany: findRecurring } } }))
vi.mock('@/lib/mcp/queries/snapshot', () => ({ getSnapshot }))
vi.mock('@/lib/mcp/queries/search', async () => {
  const actual = await vi.importActual<typeof import('@/lib/mcp/queries/search')>('@/lib/mcp/queries/search')
  return { ...actual, searchTransactions }
})

import { POST } from './route'
import { TOOL_NAMES } from '@/lib/mcp/tools'

const ORIGIN = 'https://money.example.com'

function rpc(body: unknown, token: string | null = 'tok') {
  return new Request(`${ORIGIN}/api/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  })
}

async function parse(res: Response) {
  const text = await res.text()
  // Streamable HTTP may answer as JSON or as a single SSE `data:` event.
  const data = text.startsWith('event:') || text.includes('\ndata:') || text.startsWith('data:')
    ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim())[0]
    : text
  return JSON.parse(data)
}

const validSession = () => ({
  accessToken: 'tok',
  clientId: 'c1',
  userId: 'user-1',
  scopes: 'openid',
  accessTokenExpiresAt: new Date(Date.now() + 60_000),
})

describe('POST /api/mcp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getMcpSession.mockResolvedValue(validSession())
  })

  it('rejects a request without a valid token with a 401 challenge on the real origin', async () => {
    getMcpSession.mockResolvedValue(null)
    const res = await POST(rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, null))
    expect(res.status).toBe(401)
    expect(res.headers.get('WWW-Authenticate')).toBe(
      `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`
    )
  })

  it('lists the ten read-only tools, get_recurring_expenses included', async () => {
    const res = await POST(rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))
    expect(res.status).toBe(200)
    const body = await parse(res)
    const tools = body.result.tools as any[]
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort())
    expect(tools.map((t) => t.name)).toContain('get_recurring_expenses')
    expect(tools).toHaveLength(10)
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint).toBe(true)
      expect(t.description.length).toBeGreaterThan(20)
    }
    const search = tools.find((t) => t.name === 'search_transactions')
    expect(search.description).toContain('kind: "expense"')
  })

  it('calls a tool with the userId from the token and returns JSON text', async () => {
    getSnapshot.mockResolvedValue({ netWorth: 123.45 })
    const res = await POST(rpc({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'get_snapshot', arguments: {} },
    }))
    const body = await parse(res)
    expect(getSnapshot).toHaveBeenCalledWith('user-1')
    expect(JSON.parse(body.result.content[0].text)).toEqual({ netWorth: 123.45 })
    expect(body.result.isError).toBeFalsy()
  })

  it('applies tool argument defaults and validates arguments', async () => {
    searchTransactions.mockResolvedValue({ transactions: [] })
    await POST(rpc({
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: { name: 'search_transactions', arguments: { kind: 'expense', tag: 'Taiwan' } },
    }))
    expect(searchTransactions).toHaveBeenCalledWith('user-1', expect.objectContaining({ kind: 'expense', tag: 'Taiwan', take: 20 }))

    searchTransactions.mockClear()
    const bad = await POST(rpc({
      jsonrpc: '2.0', id: 4, method: 'tools/call',
      params: { name: 'search_transactions', arguments: { take: 500 } },
    }))
    const body = await parse(bad)
    expect(searchTransactions).not.toHaveBeenCalled()
    expect(body.error || body.result?.isError).toBeTruthy()
  })

  it('returns an MCP error result without leaking the stack when a query throws', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    getSnapshot.mockRejectedValue(new Error('connection refused at db.internal:5432'))
    const res = await POST(rpc({
      jsonrpc: '2.0', id: 5, method: 'tools/call',
      params: { name: 'get_snapshot', arguments: {} },
    }))
    const body = await parse(res)
    expect(body.result.isError).toBe(true)
    expect(JSON.stringify(body)).not.toContain('db.internal')
    spy.mockRestore()
  })

  describe('get_recurring_expenses', () => {
    const day = (value: string) => new Date(`${value}T00:00:00.000Z`)

    const rule = (overrides: Record<string, unknown>) => ({
      id: 'rule-id',
      userId: 'user-1',
      name: 'Netflix',
      amount: new Prisma.Decimal('499'),
      frequency: 'MONTHLY',
      dayOfWeek: null,
      dayOfMonth: 15,
      monthOfYear: null,
      nextChargeDate: day('2026-02-15'),
      lastPostedDate: day('2026-01-15'),
      isPaused: false,
      account: { name: 'BPI Card' },
      expenseType: { name: 'Subscriptions' },
      ...overrides,
    })

    const mixedRules = () => [
      rule({}),
      rule({
        name: 'Cleaner', amount: new Prisma.Decimal('100'), frequency: 'WEEKLY', dayOfWeek: 1, dayOfMonth: null,
        nextChargeDate: day('2026-02-16'), lastPostedDate: null,
        account: { name: 'GCash' }, expenseType: { name: 'Household' },
      }),
      rule({
        name: 'Domain', amount: new Prisma.Decimal('1201.5'), frequency: 'YEARLY', dayOfMonth: 3, monthOfYear: 3,
        nextChargeDate: day('2026-03-03'), lastPostedDate: null,
      }),
      rule({
        name: 'Gym', amount: new Prisma.Decimal('2500.75'), dayOfMonth: 1, isPaused: true,
        nextChargeDate: day('2026-01-01'), lastPostedDate: day('2025-12-01'),
        expenseType: { name: 'Health' },
      }),
    ]

    // Stands in for the database: applies the query's user filter to the stored rows.
    const storeRules = (rows: ReturnType<typeof rule>[]) =>
      findRecurring.mockImplementation(async (query: any) =>
        rows.filter((r) => query?.where?.userId === undefined || r.userId === query.where.userId)
      )

    async function callTool(args: Record<string, unknown> = {}): Promise<string> {
      const res = await POST(rpc({
        jsonrpc: '2.0', id: 6, method: 'tools/call',
        params: { name: 'get_recurring_expenses', arguments: args },
      }))
      const body = await parse(res)
      expect(body.error?.message).toBeUndefined()
      expect(body.result.isError, body.result.content?.[0]?.text).toBeFalsy()
      return body.result.content[0].text
    }

    it("returns only the token user's rules, even when the arguments name another user", async () => {
      storeRules([
        rule({ name: 'Mine' }),
        rule({ name: 'Theirs', userId: 'user-2', amount: new Prisma.Decimal('9000') }),
      ])
      const result = JSON.parse(await callTool({ userId: 'user-2' }))
      expect(result.recurringExpenses.map((r: any) => r.name)).toEqual(['Mine'])
      expect(result.monthlyTotal).toBe('499.00')
    })

    it('describes each rule, with no next charge date when paused and no last charged date when never charged', async () => {
      storeRules(mixedRules())
      const result = JSON.parse(await callTool())
      expect(result.currency).toBe('PHP')
      expect(result.recurringExpenses).toEqual([
        {
          name: 'Netflix', amount: '499.00', account: 'BPI Card', category: 'Subscriptions',
          schedule: 'Monthly on the 15th', status: 'ACTIVE',
          nextChargeDate: '2026-02-15', lastChargedDate: '2026-01-15',
        },
        {
          name: 'Cleaner', amount: '100.00', account: 'GCash', category: 'Household',
          schedule: 'Weekly on Monday', status: 'ACTIVE',
          nextChargeDate: '2026-02-16', lastChargedDate: null,
        },
        {
          name: 'Domain', amount: '1201.50', account: 'BPI Card', category: 'Subscriptions',
          schedule: 'Yearly on Mar 3', status: 'ACTIVE',
          nextChargeDate: '2026-03-03', lastChargedDate: null,
        },
        {
          name: 'Gym', amount: '2500.75', account: 'BPI Card', category: 'Health',
          schedule: 'Monthly on the 1st', status: 'PAUSED',
          nextChargeDate: null, lastChargedDate: '2025-12-01',
        },
      ])
    })

    it('totals the monthly equivalent of active rules only', async () => {
      storeRules(mixedRules())
      const result = JSON.parse(await callTool())
      // 499.00 + 100.00 x 52/12 + 1201.50 / 12 = 1032.458...; the paused 2500.75 is left out.
      expect(result.monthlyTotal).toBe('1032.46')
    })

    it('serializes a monthly total beyond double precision exactly', async () => {
      // As a JSON number this total would read 86666666666666.48.
      const weekly = { amount: new Prisma.Decimal('9999999999999.98'), frequency: 'WEEKLY', dayOfWeek: 1, dayOfMonth: null }
      storeRules([rule(weekly), rule(weekly)])
      expect(await callTool()).toContain('"monthlyTotal":"86666666666666.49"')
    })
  })
})
