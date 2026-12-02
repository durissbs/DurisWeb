import { useInfiniteQuery, useQuery } from '@tanstack/vue-query'
import { computed, type MaybeRef, ref, type Ref, unref, watch } from 'vue'
import {
  serverCommandsApi,
  staffActionsApi,
  type ServerCommandFilters,
  type StaffActionFilters,
} from '@/features/serverCommands/api'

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

export function useStaffActionDays() {
  return useQuery({
    queryKey: ['staff-action-days'],
    queryFn: () => staffActionsApi.getDays(),
    refetchInterval: REFRESH_MS,
  })
}

export function useStaffActionPages(
  date: MaybeRef<string>,
  filters: MaybeRef<StaffActionFilters>,
  live: MaybeRef<boolean>,
) {
  return useInfiniteQuery({
    queryKey: computed(() => ['staff-action-day', unref(date), { ...unref(filters) }]),
    queryFn: ({ pageParam }) => staffActionsApi.getPage(unref(date), unref(filters), pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    enabled: computed(() => !!unref(date)),
    refetchInterval: computed(() => (unref(live) ? REFRESH_MS : false)),
  })
}

/**
 * The day shown: the newest at first, and still the newest when a new UTC day
 * starts while the page is open, unless the visitor chose an older day.
 */
export function useFollowedDay(available: Ref<string[] | undefined>) {
  const date = ref('')
  watch(
    available,
    (days, previous) => {
      const newest = days?.[0]
      if (!newest) return
      if (!date.value || date.value === previous?.[0] || !days.includes(date.value))
        date.value = newest
    },
    { immediate: true },
  )
  const live = computed(() => date.value !== '' && date.value === available.value?.[0])
  return { date, live }
}
