<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import ChainStatus from '@/components/transparency/ChainStatus.vue'
import {
  useFollowedDay,
  useStaffActionDays,
  useStaffActionPages,
} from '@/composables/useServerCommands'
import type {
  StaffActionCategory,
  StaffActionEntry,
  StaffActionFilters,
} from '@/features/serverCommands/api'
import { dayLabel, localTime, selectClass } from './format'

const SEARCH_DELAY_MS = 300
const CATEGORIES: Record<StaffActionCategory, { label: string; style: string }> = {
  lookup: { label: 'Looked up', style: 'border-border text-muted-foreground' },
  watch: { label: 'Watched', style: 'border-warning/50 text-warning' },
  change: { label: 'Changed', style: 'border-danger/50 text-danger' },
  move: { label: 'Moved', style: 'border-border text-muted-foreground' },
  admin: { label: 'Admin', style: 'border-warning/50 text-warning' },
  other: { label: 'Other', style: 'border-border text-muted-foreground' },
}

const days = useStaffActionDays()
const { date, live } = useFollowedDay(computed(() => days.data.value?.days))

const staff = ref('')
const category = ref<StaffActionCategory | ''>('')
const player = ref('')
const playerName = ref('')
let playerTimer: ReturnType<typeof setTimeout> | undefined
watch(player, (value) => {
  clearTimeout(playerTimer)
  playerTimer = setTimeout(() => {
    playerName.value = value.trim()
  }, SEARCH_DELAY_MS)
})
onUnmounted(() => clearTimeout(playerTimer))
const filters = computed<StaffActionFilters>(() => ({
  staff: staff.value,
  target: playerName.value,
  category: category.value,
}))
const isFiltered = computed(() => !!(staff.value || player.value || category.value))

const pages = useStaffActionPages(date, filters, live)
const first = computed(() => pages.data.value?.pages[0])
const entries = computed<StaffActionEntry[]>(
  () => pages.data.value?.pages.flatMap((page) => page.entries) ?? [],
)
const staffNames = computed(() => {
  const options = first.value?.staff ?? []
  return staff.value && !options.includes(staff.value) ? [...options, staff.value].sort() : options
})
const delayHours = computed(() => days.data.value?.delayHours ?? 24)

function clearFilters() {
  staff.value = ''
  category.value = ''
  player.value = ''
  playerName.value = ''
}
</script>

<template>
  <div class="space-y-6">
    <div class="max-w-prose space-y-2 text-muted-foreground">
      <p>
        What staff do in the game: loading or removing items, restoring, advancing or moving a
        character, and looking up or watching a player. Lookups name the player but never what
        was found, such as their location. Watching a player shows the reason given.
      </p>
      <p class="text-sm">
        Actions appear {{ delayHours }} hours after they happen, so this log can't tell anyone
        who is online or being looked at right now. Staff chat, echoes and building tools are not
        listed. Entries are kept for 90 days. Times are in your timezone.
      </p>
    </div>

    <div
      v-if="days.isError.value || pages.isError.value"
      role="alert"
      class="space-y-4 rounded-lg border border-border bg-ink-high/50 px-6 py-12 text-center"
    >
      <p>The staff action log isn't available right now.</p>
      <Button variant="outline" @click="days.isError.value ? days.refetch() : pages.refetch()">
        Try again
      </Button>
    </div>

    <div
      v-else-if="days.isLoading.value || (date && pages.isLoading.value)"
      role="status"
      class="flex h-64 items-center justify-center rounded-lg border border-border bg-ink-high/50 text-muted-foreground"
    >
      Loading staff actions...
    </div>

    <div
      v-else-if="!days.data.value?.days.length"
      role="status"
      class="flex h-64 items-center justify-center rounded-lg border border-border bg-ink-high/50 text-muted-foreground"
    >
      No staff actions have been published yet.
    </div>

    <template v-else-if="first">
      <ChainStatus :chain="first.chain" :head="days.data.value.head" :retention-days="90" />

      <section
        aria-label="Filters"
        class="grid gap-4 sm:grid-cols-2 lg:grid-cols-[12rem_12rem_minmax(0,1fr)_12rem_auto] lg:items-end"
      >
        <div class="space-y-2">
          <Label for="staff-actions-day">Day (UTC)</Label>
          <select id="staff-actions-day" v-model="date" :class="selectClass">
            <option v-for="option in days.data.value.days" :key="option" :value="option">
              {{ dayLabel(option) }}
            </option>
          </select>
        </div>
        <div class="space-y-2">
          <Label for="staff-actions-staff">Staff</Label>
          <select id="staff-actions-staff" v-model="staff" :class="selectClass">
            <option value="">All staff</option>
            <option v-for="option in staffNames" :key="option" :value="option">
              {{ option }}
            </option>
          </select>
        </div>
        <div class="space-y-2">
          <Label for="staff-actions-player">Player</Label>
          <Input
            id="staff-actions-player"
            v-model="player"
            type="search"
            autocomplete="off"
            maxlength="40"
            placeholder="A character's name"
          />
        </div>
        <div class="space-y-2">
          <Label for="staff-actions-category">Kind</Label>
          <select id="staff-actions-category" v-model="category" :class="selectClass">
            <option value="">Any</option>
            <option v-for="(shown, name) in CATEGORIES" :key="name" :value="name">
              {{ shown.label }}
            </option>
          </select>
        </div>
        <Button variant="ghost" :disabled="!isFiltered" @click="clearFilters">Clear</Button>
      </section>

      <p role="status" class="text-sm text-muted-foreground">
        {{ first.matched }} of {{ first.total }} actions match; showing the newest
        {{ entries.length }}.
      </p>

      <div
        v-if="entries.length === 0"
        role="status"
        class="space-y-4 rounded-lg border border-border bg-ink-high/50 px-6 py-12 text-center"
      >
        <p>No staff actions match these filters.</p>
        <Button variant="outline" :disabled="!isFiltered" @click="clearFilters">Clear filters</Button>
      </div>

      <template v-else>
        <ol class="divide-y divide-border rounded-lg border border-border bg-ink-high/50">
          <li v-for="entry in entries" :key="entry.hash" class="space-y-1 px-4 py-3">
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
              <time :datetime="entry.time" :title="entry.time" class="font-mono text-foreground">
                {{ localTime(entry.time) }}
              </time>
              <span
                :class="[
                  'rounded border px-1.5 text-xs uppercase tracking-wide',
                  CATEGORIES[entry.category].style,
                ]"
              >
                {{ CATEGORIES[entry.category].label }}
              </span>
              <span class="text-foreground">
                {{ entry.staff }} used <code class="font-mono">{{ entry.command }}</code>
                <template v-if="entry.target"> on {{ entry.target }}</template>
              </span>
            </div>
            <p v-if="entry.args" class="font-mono text-sm break-all text-muted-foreground">
              {{ entry.command }} {{ entry.args }}
            </p>
            <p v-if="entry.reason" class="text-sm text-muted-foreground">
              Reason: {{ entry.reason }}
            </p>
          </li>
        </ol>
        <div v-if="pages.hasNextPage.value" class="text-center">
          <Button
            variant="outline"
            :disabled="pages.isFetchingNextPage.value"
            @click="pages.fetchNextPage()"
          >
            {{ pages.isFetchingNextPage.value ? 'Loading...' : 'Load older entries' }}
          </Button>
        </div>
      </template>
    </template>
  </div>
</template>
