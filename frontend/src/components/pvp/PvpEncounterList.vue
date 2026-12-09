<script setup lang="ts">
import { ref } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { pvpApi } from '@/features/pvp/api'

const page = ref(1)
const { data, isLoading, isError } = useQuery({
  queryKey: ['pvp-encounters', page],
  queryFn: () => pvpApi.getEncounters(page.value),
  refetchInterval: 60_000,
})

function dateLabel(value: string): string {
  return new Date(value).toLocaleString()
}

function durationLabel(seconds: number): string {
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}
</script>

<template>
  <section class="space-y-4" aria-label="Non-fatal PvP encounters">
    <p class="text-sm text-muted-foreground">
      Completed encounters without player deaths. Published at least 30 minutes after closure.
    </p>
    <p v-if="isLoading" role="status">Loading encounters…</p>
    <p v-else-if="isError" role="alert">Encounters are temporarily unavailable.</p>
    <p v-else-if="!data?.data.length">No encounters on this page.</p>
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
        No deaths · {{ durationLabel(encounter.durationSeconds) }} ·
        {{ encounter.participants.length }} participants
      </p>
      <div class="flex flex-wrap gap-2">
        <span
          v-for="(participant, index) in encounter.participants"
          :key="index"
          class="rounded border border-border px-2 py-1 text-sm"
        >
          {{ participant.name }} ({{ participant.level }})
        </span>
      </div>
    </article>
    <div class="flex gap-2 items-center">
      <button
        type="button"
        class="rounded border border-border px-3 py-2 disabled:opacity-50"
        :disabled="page === 1 || isLoading"
        @click="page--"
      >
        Previous
      </button>
      <span>Page {{ page }}</span>
      <button
        type="button"
        class="rounded border border-border px-3 py-2 disabled:opacity-50"
        :disabled="!data?.hasMore || isLoading"
        @click="page++"
      >
        Next
      </button>
    </div>
  </section>
</template>
