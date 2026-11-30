import { useInfiniteQuery, useQuery } from '@tanstack/vue-query'
import { computed, type MaybeRef, unref } from 'vue'
import { serverCommandsApi, type ServerCommandFilters } from '@/features/serverCommands/api'

const REFRESH_MS = 30_000

export function useServerCommandDays() {
  return useQuery({
    queryKey: ['server-command-days'],
    queryFn: () => serverCommandsApi.getDays(),
    refetchInterval: REFRESH_MS,
  })
}

/**
 * A day's matching entries, newest first, a page at a time. `live` is true
 * for the newest day, the only file still growing, which refreshes itself.
 */
export function useServerCommandPages(
  date: MaybeRef<string>,
  filters: MaybeRef<ServerCommandFilters>,
  live: MaybeRef<boolean>,
) {
  return useInfiniteQuery({
    queryKey: computed(() => ['server-command-day', unref(date), { ...unref(filters) }]),
    queryFn: ({ pageParam }) => serverCommandsApi.getPage(unref(date), unref(filters), pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    enabled: computed(() => !!unref(date)),
    refetchInterval: computed(() => (unref(live) ? REFRESH_MS : false)),
  })
}
