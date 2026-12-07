import type {
  Transaction,
  TransactionCreate,
  PaginatedTransactions,
  GetTransactionsParams,
  Stats,
  ChartDataPoint,
  GetChartDataParams,
} from '@/types'

const STORAGE_KEY = 'salla_mock_transactions_v2'

const INITIAL_TRANSACTIONS: Transaction[] = [
  {
    id: 1,
    client_name: 'شركة النماء للمقاولات',
    type: 'DEPOSIT',
    amount_cents: 15000000,
    payment_method: 'نقداً',
    status: 'COMPLETED',
    is_pinned: 1,
    is_archived: 0,
    is_deleted: 0,
    created_at: new Date(Date.now() - 3600000 * 24 * 2).toISOString(),
  },
  {
    id: 2,
    client_name: 'مؤسسة الأفق للتجارة',
    type: 'WITHDRAWAL',
    amount_cents: 4500000,
    payment_method: 'تحويل مصرفي',
    status: 'COMPLETED',
    is_pinned: 0,
    is_archived: 0,
    is_deleted: 0,
    created_at: new Date(Date.now() - 3600000 * 24 * 5).toISOString(),
  },
  {
    id: 3,
    client_name: 'منتجع MJS',
    type: 'DEPOSIT',
    amount_cents: 50000000,
    payment_method: 'نقداً',
    status: 'COMPLETED',
    is_pinned: 1,
    is_archived: 0,
    is_deleted: 0,
    created_at: new Date(Date.now() - 3600000 * 24 * 10).toISOString(),
  },
]

function getStoredTransactions(): Transaction[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_TRANSACTIONS))
      return INITIAL_TRANSACTIONS
    }
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_TRANSACTIONS))
      return INITIAL_TRANSACTIONS
    }
    return parsed.map((t, idx) => ({
      ...t,
      id: typeof t.id === 'number' && !isNaN(t.id) ? t.id : idx + 1,
      is_pinned: t.is_pinned ?? 0,
      is_archived: t.is_archived ?? 0,
      is_deleted: t.is_deleted ?? 0,
      payment_method: t.payment_method || 'نقداً',
    }))
  } catch {
    return INITIAL_TRANSACTIONS
  }
}

function saveStoredTransactions(txs: Transaction[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(txs))
  } catch (e) {
    console.error('Failed to save mock transactions:', e)
  }
}

export function initMockElectronAPI() {
  if (typeof window === 'undefined') return
  if (window.electronAPI) return // Already defined in Electron desktop runtime

  console.log('[MockAPI] Initializing localStorage fallback for web browser mode')

  window.electronAPI = {
    getTransactions: async (params: GetTransactionsParams): Promise<PaginatedTransactions> => {
      const page = params?.page ?? 1
      const pageSize = params?.pageSize ?? 10
      const search = (params?.search ?? '').trim().toLowerCase()
      const type = params?.type ?? 'ALL'
      const status = params?.status ?? 'ACTIVE'

      let all = getStoredTransactions()

      if (status === 'ACTIVE') {
        all = all.filter((t) => (t.is_deleted ?? 0) === 0 && (t.is_archived ?? 0) === 0)
      } else if (status === 'ARCHIVED') {
        all = all.filter((t) => (t.is_deleted ?? 0) === 0 && (t.is_archived ?? 1) === 1)
      } else if (status === 'TRASH') {
        all = all.filter((t) => (t.is_deleted ?? 0) === 1)
      } else if (status === 'ALL_NON_DELETED') {
        all = all.filter((t) => (t.is_deleted ?? 0) === 0)
      }

      if (search) {
        all = all.filter((t) => (t.client_name && t.client_name.toLowerCase().includes(search)) || (t.person_name && t.person_name.toLowerCase().includes(search)) || (t.notes && t.notes.toLowerCase().includes(search)))
      }

      if (type !== 'ALL') {
        all = all.filter((t) => t.type === type)
      }

      all.sort((a, b) => {
        const pinA = a.is_pinned ?? 0
        const pinB = b.is_pinned ?? 0
        if (pinA !== pinB) return pinB - pinA
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      })

      const total = all.length
      const start = (page - 1) * pageSize
      const data = all.slice(start, start + pageSize)

      return { data, total, page, pageSize }
    },

    createTransaction: async (payload: TransactionCreate): Promise<Transaction> => {
      const all = getStoredTransactions()
      const maxId = all.reduce((max, t) => {
        const validId = typeof t.id === 'number' && !isNaN(t.id) ? t.id : 0
        return Math.max(max, validId)
      }, 0)
      const newTx: Transaction = {
        id: maxId + 1,
        client_name: payload.client_name.trim(),
        type: payload.type,
        subtype: payload.subtype || 'REGULAR',
        person_name: payload.person_name?.trim(),
        person_names: payload.person_names?.map((n) => n.trim()).filter(Boolean),
        invoice_items: payload.invoice_items,
        amount_cents: Number(payload.amount_cents) || 0,
        payment_method: payload.payment_method || 'نقداً',
        notes: (payload.notes || '').trim(),
        status: payload.status || 'COMPLETED',
        is_pinned: 0,
        is_archived: 0,
        is_deleted: 0,
        created_at: payload.created_at || new Date().toISOString(),
      }
      saveStoredTransactions([newTx, ...all])
      return newTx
    },

    getStats: async (): Promise<Stats> => {
      const all = getStoredTransactions().filter((t) => (t.is_deleted ?? 0) === 0)
      let dep = 0
      let withd = 0
      let cashDep = 0
      let cashWithd = 0
      let bankDep = 0
      let bankWithd = 0
      let depCnt = 0
      let withdCnt = 0
      let cashDepCnt = 0
      let bankDepCnt = 0
      let cashWithdCnt = 0
      let bankWithdCnt = 0
      const accounts = new Set<string>()

      all.forEach((tx) => {
        if (tx.client_name) accounts.add(tx.client_name.trim())
        const isCash = !tx.payment_method || tx.payment_method === 'نقداً' || tx.payment_method === 'CASH'

        if (tx.type === 'DEPOSIT') {
          dep += tx.amount_cents
          depCnt += 1
          if (isCash) {
            cashDep += tx.amount_cents
            cashDepCnt += 1
          } else {
            bankDep += tx.amount_cents
            bankDepCnt += 1
          }
        } else {
          withd += tx.amount_cents
          withdCnt += 1
          if (isCash) {
            cashWithd += tx.amount_cents
            cashWithdCnt += 1
          } else {
            bankWithd += tx.amount_cents
            bankWithdCnt += 1
          }
        }
      })

      return {
        total_balance_cents: dep - withd,
        total_deposits_cents: dep,
        total_withdrawals_cents: withd,
        active_accounts: accounts.size,
        deposit_count: depCnt,
        withdrawal_count: withdCnt,
        cash_balance_cents: cashDep - cashWithd,
        cash_deposits_cents: cashDep,
        cash_withdrawals_cents: cashWithd,
        cash_deposit_count: cashDepCnt,
        cash_withdrawal_count: cashWithdCnt,
        bank_balance_cents: bankDep - bankWithd,
        bank_deposits_cents: bankDep,
        bank_withdrawals_cents: bankWithd,
        bank_deposit_count: bankDepCnt,
        bank_withdrawal_count: bankWithdCnt,
      }
    },

    getChartData: async (params: GetChartDataParams): Promise<ChartDataPoint[]> => {
      const timeframe = params?.timeframe ?? '3m'
      const days = timeframe === '7d' ? 7 : timeframe === '30d' ? 30 : 90
      const all = getStoredTransactions().filter((t) => (t.is_deleted ?? 0) === 0)

      const map = new Map<string, { dep: number; withd: number }>()
      all.forEach((tx) => {
        const dateKey = tx.created_at.slice(0, 10)
        const current = map.get(dateKey) || { dep: 0, withd: 0 }
        if (tx.type === 'DEPOSIT') current.dep += tx.amount_cents
        else current.withd += tx.amount_cents
        map.set(dateKey, current)
      })

      const result: ChartDataPoint[] = []
      const now = new Date()
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(now)
        d.setDate(d.getDate() - i)
        const dateKey = d.toISOString().slice(0, 10)
        const entry = map.get(dateKey) || { dep: 0, withd: 0 }
        const dateLabel = new Intl.DateTimeFormat('ar-LY', { day: 'numeric', month: 'short' }).format(d)
        result.push({
          date: dateKey,
          dateLabel,
          deposits: entry.dep / 100,
          withdrawals: entry.withd / 100,
          deposits_cents: entry.dep,
          withdrawals_cents: entry.withd,
        })
      }
      return result
    },

    togglePin: async (id: number) => {
      const all = getStoredTransactions()
      let is_pinned = 0
      const updated = all.map((t) => {
        if (t.id === id) {
          is_pinned = t.is_pinned === 1 ? 0 : 1
          return { ...t, is_pinned }
        }
        return t
      })
      saveStoredTransactions(updated)
      return { success: true, is_pinned }
    },

    deleteTransaction: async (id: number, permanent?: boolean) => {
      let all = getStoredTransactions()
      if (permanent) {
        all = all.filter((t) => t.id !== id)
      } else {
        all = all.map((t) => (t.id === id ? { ...t, is_deleted: 1 } : t))
      }
      saveStoredTransactions(all)
      return { success: true }
    },

    restoreTransaction: async (id: number) => {
      const all = getStoredTransactions()
      const updated = all.map((t) => (t.id === id ? { ...t, is_deleted: 0, is_archived: 0 } : t))
      saveStoredTransactions(updated)
      return { success: true }
    },

    archiveTransaction: async (id: number) => {
      const all = getStoredTransactions()
      let is_archived = 0
      const updated = all.map((t) => {
        if (t.id === id) {
          is_archived = t.is_archived === 1 ? 0 : 1
          return { ...t, is_archived }
        }
        return t
      })
      saveStoredTransactions(updated)
      return { success: true, is_archived }
    },

    deleteEntityTransactions: async (clientName: string, permanent?: boolean) => {
      let all = getStoredTransactions()
      const trimmed = clientName.trim()
      if (permanent) {
        all = all.filter((t) => t.client_name.trim() !== trimmed)
      } else {
        all = all.map((t) => (t.client_name.trim() === trimmed ? { ...t, is_deleted: 1 } : t))
      }
      saveStoredTransactions(all)
      return { success: true }
    },

    restoreEntityTransactions: async (clientName: string) => {
      const all = getStoredTransactions()
      const trimmed = clientName.trim()
      const updated = all.map((t) =>
        t.client_name.trim() === trimmed ? { ...t, is_deleted: 0, is_archived: 0 } : t
      )
      saveStoredTransactions(updated)
      return { success: true }
    },

    updateEntityName: async (p: { oldName: string; newName: string }) => {
      const all = getStoredTransactions()
      const oldTrim = p.oldName.trim()
      const newTrim = p.newName.trim()
      let updatedCount = 0
      const updated = all.map((t) => {
        if (t.client_name.trim() === oldTrim) {
          updatedCount++
          return { ...t, client_name: newTrim }
        }
        return t
      })
      saveStoredTransactions(updated)
      return { success: true, updatedCount }
    },

    restoreAllTransactions: async (txs: Transaction[]) => {
      saveStoredTransactions(txs || [])
      return { success: true, restoredCount: txs?.length ?? 0 }
    },

    updateTransactionNotes: async (p: { id: number; notes: string }) => {
      const all = getStoredTransactions()
      const trimmedNotes = (p.notes || '').trim()
      const updated = all.map((t) => (t.id === p.id ? { ...t, notes: trimmedNotes } : t))
      saveStoredTransactions(updated)
      return { success: true, id: p.id, notes: trimmedNotes }
    },

    updateTransaction: async (p: any) => {
      const all = getStoredTransactions()
      const idx = all.findIndex((t) => t.id === p.id)
      if (idx === -1) return { success: false, error: 'المعاملة غير موجودة' }
      const updated = {
        ...all[idx],
        ...p,
        notes: p.notes !== undefined ? (p.notes || '').trim() : all[idx].notes,
      }
      all[idx] = updated
      saveStoredTransactions(all)
      return { success: true, transaction: updated }
    },

    deleteTransactionsBatch: async (ids: number[], permanent?: boolean) => {
      let all = getStoredTransactions()
      const set = new Set(ids)
      if (permanent) {
        all = all.filter((t) => !set.has(t.id))
      } else {
        all = all.map((t) => (set.has(t.id) ? { ...t, is_deleted: 1 } : t))
      }
      saveStoredTransactions(all)
      return { success: true, count: ids.length }
    },

    archiveTransactionsBatch: async (ids: number[]) => {
      const all = getStoredTransactions()
      const set = new Set(ids)
      const updated = all.map((t) => (set.has(t.id) ? { ...t, is_archived: 1 } : t))
      saveStoredTransactions(updated)
      return { success: true, count: ids.length }
    },

    restoreTransactionsBatch: async (ids: number[]) => {
      const all = getStoredTransactions()
      const set = new Set(ids)
      const updated = all.map((t) => (set.has(t.id) ? { ...t, is_deleted: 0, is_archived: 0 } : t))
      saveStoredTransactions(updated)
      return { success: true, count: ids.length }
    },

    deleteEntitiesBatch: async (clientNames: string[], permanent?: boolean) => {
      let all = getStoredTransactions()
      const set = new Set(clientNames.map((n) => n.trim()))
      if (permanent) {
        all = all.filter((t) => !set.has(t.client_name.trim()))
      } else {
        all = all.map((t) => (set.has(t.client_name.trim()) ? { ...t, is_deleted: 1 } : t))
      }
      saveStoredTransactions(all)
      return { success: true, count: clientNames.length }
    },

    restoreEntitiesBatch: async (clientNames: string[]) => {
      const all = getStoredTransactions()
      const set = new Set(clientNames.map((n) => n.trim()))
      const updated = all.map((t) => (set.has(t.client_name.trim()) ? { ...t, is_deleted: 0, is_archived: 0 } : t))
      saveStoredTransactions(updated)
      return { success: true, count: clientNames.length }
    },

    savePDF: async (params?: { filename?: string; landscape?: boolean; showInFolder?: boolean }) => {
      try {
        window.print()
        return {
          success: true,
          filePath: params?.filename || 'document.pdf',
          filename: params?.filename || 'document.pdf',
        }
      } catch (e: any) {
        return { success: false, error: e?.message }
      }
    },

    sendWhatsApp: async (params: { phone?: string; message?: string; filePath?: string }) => {
      const cleanPhone = params.phone ? params.phone.replace(/\D/g, '') : ''
      const encodedMsg = params.message ? encodeURIComponent(params.message) : ''
      const url = cleanPhone ? `https://wa.me/${cleanPhone}?text=${encodedMsg}` : `https://wa.me/?text=${encodedMsg}`
      window.open(url, '_blank')
      return { success: true }
    },

    copyFileToClipboard: async (_filePath: string) => {
      return { success: true }
    },

    openExternal: async (url: string) => {
      window.open(url, '_blank')
      return { success: true }
    },

    showItemInFolder: async (_filePath: string) => {
      return { success: true }
    },

    openPath: async (_filePath: string) => {
      return { success: true }
    },
  }
}
