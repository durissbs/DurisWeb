import { apiClient as api } from '@/services/httpClient'

// Public log of the commands run on the server. The backend contract is in
// backend/src/services/serverCommandLog.ts.
export type ServerCommandKind = 'login' | 'command' | 'notice'

export interface ServerCommandEntry {
  seq: number
  /** UTC, `YYYY-MM-DDTHH:MM:SSZ`. */
  time: string
  kind: ServerCommandKind
  /** The account that logged in. */
  account: string
  /** Public name of the SSH key used to log in. */
  key: string
  /** The account the command ran as, e.g. root after sudo. */
  user: string
  cwd: string
  command: string
  session: number
  prev: string
  hash: string
}

export interface ServerCommandChain {
  intact: boolean
  brokenAtLine?: number
  reason?: 'changed' | 'earlier-days-missing'
  startsChain: boolean
}

export interface ServerCommandPage {
  date: string
  /** Matching entries, newest first. */
  entries: ServerCommandEntry[]
  total: number
  matched: number
  nextBefore: number | null
  accounts: string[]
  keys: string[]
  chain: ServerCommandChain
}

export interface ServerCommandDays {
  /** Newest first. */
  days: string[]
  head: { seq: number; hash: string; time: string } | null
}

export interface ServerCommandFilters {
  text: string
  account: string
  key: string
  kind: ServerCommandKind | ''
}

export const serverCommandsApi = {
  getDays: async () => {
    const response = await api.get('/api/public/server-commands')
    return response.data as ServerCommandDays
  },

  getPage: async (date: string, filters: ServerCommandFilters, before?: number) => {
    const response = await api.get(`/api/public/server-commands/${date}`, {
      params: {
        before,
        q: filters.text || undefined,
        account: filters.account || undefined,
        key: filters.key || undefined,
        kind: filters.kind || undefined,
      },
    })
    return response.data as ServerCommandPage
  },
}
