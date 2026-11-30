import { useQuery } from '@tanstack/vue-query'
import { computed, type MaybeRef, unref } from 'vue'
import { serverCommandsApi } from '@/features/serverCommands/api'

const REFRESH_MS = 30_000

/** Today's UTC date, which is the day file still being written. */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10)
}

export function useServerCommandDays() {
  return useQuery({
    queryKey: ['server-command-days'],
    queryFn: () => serverCommandsApi.getDays(),
    refetchInterval: REFRESH_MS,
  })
}

export function useServerCommandDay(date: MaybeRef<string>) {
  return useQuery({
    queryKey: computed(() => ['server-command-day', unref(date)]),
    queryFn: () => serverCommandsApi.getDay(unref(date)),
    enabled: computed(() => !!unref(date)),
    // Past days are complete; only today's file grows.
    refetchInterval: computed(() => (unref(date) === todayUtc() ? REFRESH_MS : false)),
  })
}
