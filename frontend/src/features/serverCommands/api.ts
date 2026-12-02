import { apiClient as api } from '@/services/httpClient'

// Public summaries of the commands run on the server, and the public log of
// what staff do in the game. The backend contracts are in
// backend/src/services/serverCommandLog.ts and staffActionLog.ts.
export type ServerCommandKind = 'login' | 'command' | 'notice'

export interface ServerCommandEntry {
  v: 2
  seq: number
  /** UTC, `YYYY-MM-DDTHH:MM:SSZ`. */
  time: string
  kind: ServerCommandKind
  /** Public name of the SSH key used to log in. */
  who: string
  /** The command ran as root, e.g. after sudo. */
  as_root: boolean
  /** What kind of command it was, never its text. */
  categories: string[]
  flags: string[]
  /** Database tables the command wrote. */
  tables: string[]
  /** The text of a notice. */
  note: string
  /** SHA-256 of the private full entry, for auditors. */
  commit: string
  session: number
  prev: string
  hash: string
}

export interface ChainStatus {
  intact: boolean
  brokenAtLine?: number
  reason?: 'changed' | 'earlier-days-missing'
  startsChain: boolean
}

export interface ChainHead {
  seq: number
  hash: string
  time: string
}

export interface ServerCommandPage {
  date: string
  /** Matching entries, newest first. */
  entries: ServerCommandEntry[]
  total: number
  matched: number
  nextBefore: number | null
  whos: string[]
  chain: ChainStatus
}

export interface ServerCommandDays {
  /** Newest first. */
  days: string[]
  head: ChainHead | null
}

export interface ServerCommandFilters {
  who: string
  kind: ServerCommandKind | ''
  category: string
  flag: string
}

export type StaffActionCategory = 'lookup' | 'watch' | 'change' | 'move' | 'admin' | 'other'

export interface StaffActionEntry {
  v: 1
  seq: number
  time: string
  staff: string
  command: string
  category: StaffActionCategory
  /** The player the command was used on, or empty. */
  target: string
  /** The arguments, for categories that show them. */
  args: string
  reason: string
  prev: string
  hash: string
}

export interface StaffActionPage {
  date: string
  entries: StaffActionEntry[]
  total: number
  matched: number
  nextBefore: number | null
  staff: string[]
  chain: ChainStatus
}

export interface StaffActionDays {
  days: string[]
  head: ChainHead | null
  /** Hours before an action is shown. */
  delayHours: number
}

export interface StaffActionFilters {
  staff: string
  target: string
  category: StaffActionCategory | ''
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
        who: filters.who || undefined,
        kind: filters.kind || undefined,
        category: filters.category || undefined,
        flag: filters.flag || undefined,
      },
    })
    return response.data as ServerCommandPage
  },
}

export const staffActionsApi = {
  getDays: async () => {
    const response = await api.get('/api/public/staff-actions')
    return response.data as StaffActionDays
  },

  getPage: async (date: string, filters: StaffActionFilters, before?: number) => {
    const response = await api.get(`/api/public/staff-actions/${date}`, {
      params: {
        before,
        staff: filters.staff || undefined,
        target: filters.target || undefined,
        category: filters.category || undefined,
      },
    })
    return response.data as StaffActionPage
  },
}
