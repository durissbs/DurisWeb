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

export interface ServerCommandDay {
  date: string
  /** Newest first. */
  entries: ServerCommandEntry[]
  total: number
  chain: { intact: boolean; brokenAtLine?: number; startsChain: boolean }
}

export const serverCommandsApi = {
  getDays: async () => {
    const response = await api.get('/api/public/server-commands')
    return response.data as { days: string[] }
  },

  getDay: async (date: string) => {
    const response = await api.get(`/api/public/server-commands/${date}`)
    return response.data as ServerCommandDay
  },
}
