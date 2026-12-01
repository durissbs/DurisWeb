import { useQuery } from '@tanstack/vue-query'
import { computed, type MaybeRef, unref } from 'vue'
import { publicStatsApi, type FactionOverlapDays } from '@/features/publicStats/api'

export function useFactionActivity(date: MaybeRef<string>) {
  return useQuery({
    queryKey: computed(() => ['faction-activity', unref(date)]),
    queryFn: () => publicStatsApi.getFactionActivity(unref(date)),
    staleTime: 1000 * 60 * 10, // 10 minutes
    enabled: computed(() => !!unref(date)),
  })
}

export function useFactionOverlap(days: MaybeRef<FactionOverlapDays>) {
  return useQuery({
    queryKey: computed(() => ['faction-overlap', unref(days)]),
    queryFn: () => publicStatsApi.getFactionOverlap(unref(days)),
    staleTime: 1000 * 60 * 10, // 10 minutes
  })
}

export function useAvailableDates() {
  return useQuery({
    queryKey: ['available-dates'],
    queryFn: () => publicStatsApi.getAvailableDates(),
    staleTime: 1000 * 60 * 10, // 10 minutes
  })
}

export function usePlayerActivity(days: MaybeRef<FactionOverlapDays>) {
  return useQuery({
    queryKey: computed(() => ['player-activity', unref(days)]),
    queryFn: () => publicStatsApi.getPlayerActivity(unref(days)),
    staleTime: 1000 * 60,
  })
}
