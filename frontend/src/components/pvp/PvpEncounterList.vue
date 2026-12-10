<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { pvpApi } from '@/features/pvp/api'

const props = defineProps<{ kind: 'all' | 'nonfatal' | 'fatal' }>()
const cursors = ref<Array<string | undefined>>([undefined])
const cursor = computed(() => cursors.value.at(-1))
watch(
  () => props.kind,
  () => {
    cursors.value = [undefined]
  },
)
const { data, isLoading, isError, refetch } = useQuery({
  queryKey: ['pvp-encounters', computed(() => props.kind), cursor],
  queryFn: () => pvpApi.getEncounters(props.kind, cursor.value),
  staleTime: 0,
  gcTime: 0,
})

function dateLabel(value: string): string {
  return new Date(value).toLocaleString()
}

function durationLabel(seconds: number): string {
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

function next() {
  if (data.value?.nextCursor) cursors.value.push(data.value.nextCursor)
}

function refresh() {
  cursors.value = [undefined]
  void refetch()
}
</script>

<template>
  <section class="space-y-4" aria-label="PvP encounters">
    <p class="text-sm text-muted-foreground">
      Completed encounters are published at least one hour after closure and recording.
    </p>
    <button type="button" class="rounded border border-border px-3 py-2" @click="refresh">
      Refresh
    </button>
    <p v-if="isLoading" role="status">Loading encounters…</p>
    <p v-else-if="isError || data?.available === false" role="alert">
      Encounters are temporarily unavailable.
    </p>
    <p v-else-if="!data?.data.length">No encounters on this page.</p>
    <template v-else>
      <article
        v-for="encounter in data?.data ?? []"
        :key="encounter.id"
        class="rounded-lg border border-border bg-background p-4 space-y-2"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-medium">{{ encounter.room }}</h3>
          <span class="text-sm text-muted-foreground">{{ dateLabel(encounter.closedAt) }}</span>
        </div>
        <p class="text-sm">
          {{ encounter.fatal ? 'Fatal encounter' : 'No deaths' }} ·
          {{ durationLabel(encounter.durationSeconds) }} ·
          {{ encounter.participants.length }} participants
        </p>
        <div v-for="side in [1, 2]" :key="side" class="space-y-1">
          <h4 class="text-sm font-medium">{{ side === 1 ? 'Goodies' : 'Evils' }}</h4>
          <div class="flex flex-wrap gap-2">
            <span
              v-for="participant in encounter.participants.filter((p) => p.side === side)"
              :key="participant.name"
              class="rounded border border-border px-2 py-1 text-sm"
            >
              {{ participant.name }} ({{ participant.level }})
            </span>
          </div>
        </div>
      </article>
    </template>
    <div class="flex gap-2 items-center">
      <button
        type="button"
        class="rounded border border-border px-3 py-2 disabled:opacity-50"
        :disabled="cursors.length === 1 || isLoading"
        @click="cursors.pop()"
      >
        Previous
      </button>
      <span>Page {{ cursors.length }}</span>
      <button
        type="button"
        class="rounded border border-border px-3 py-2 disabled:opacity-50"
        :disabled="!data?.nextCursor || isLoading || isError"
        @click="next"
      >
        Next
      </button>
    </div>
  </section>
</template>
