<script setup lang="ts">
import { computed, ref } from 'vue'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import ChainStatus from '@/components/transparency/ChainStatus.vue'
import {
  useFollowedDay,
  useServerCommandDays,
  useServerCommandPages,
} from '@/composables/useServerCommands'
import type {
  ServerCommandEntry,
  ServerCommandFilters,
  ServerCommandKind,
} from '@/features/serverCommands/api'
import { dayLabel, localTime, selectClass } from './format'

const CATEGORIES: Record<string, string> = {
  inspect: 'Looked at files or status',
  'edit-files': 'Changed files',
  'build-deploy': 'Build or deploy',
  'service-control': 'Started, stopped or restarted a service',
  script: 'Ran a script',
  shell: 'Opened a shell',
  'database-read': 'Read the database',
  'database-write': 'Changed the database',
  'database-session': 'Database prompt',
  'database-script': 'Database script from a file',
  'interactive-program': 'Interactive program',
  cache: 'Cache command',
  'web-request': 'Web request',
  'file-transfer': 'File transfer',
  packages: 'Installed or updated packages',
  other: 'Other',
}
const FLAGS: Record<string, { label: string; style: string }> = {
  'database-write': { label: 'Database changed', style: 'border-danger/50 text-danger' },
  'player-files': { label: 'Player files changed', style: 'border-danger/50 text-danger' },
  'audit-system': { label: 'Audit system touched', style: 'border-danger/50 text-danger' },
  'not-recorded': { label: 'Contents not recorded', style: 'border-warning/50 text-warning' },
}

const days = useServerCommandDays()
const { date, live } = useFollowedDay(computed(() => days.data.value?.days))

const who = ref('')
const kind = ref<ServerCommandKind | ''>('')
const category = ref('')
const flag = ref('')
const filters = computed<ServerCommandFilters>(() => ({
  who: who.value,
  kind: kind.value,
  category: category.value,
  flag: flag.value,
}))
const isFiltered = computed(() => !!(who.value || kind.value || category.value || flag.value))

const pages = useServerCommandPages(date, filters, live)
const first = computed(() => pages.data.value?.pages[0])
const entries = computed<ServerCommandEntry[]>(
  () => pages.data.value?.pages.flatMap((page) => page.entries) ?? [],
)
const whos = computed(() => {
  const options = first.value?.whos ?? []
  return who.value && !options.includes(who.value) ? [...options, who.value].sort() : options
})

function clearFilters() {
  who.value = ''
  kind.value = ''
  category.value = ''
  flag.value = ''
}

function categoryLabel(name: string): string {
  return CATEGORIES[name] ?? name
}

const kindStyles: Record<ServerCommandKind, string> = {
  command: 'border-border text-muted-foreground',
  login: 'border-success/50 text-success',
  notice: 'border-warning/50 text-warning',
}
</script>

<template>
  <div class="space-y-6">
    <div class="max-w-prose space-y-2 text-muted-foreground">
      <p>
        Every command run on the game server's shell, by staff or AI agents, is recorded. Here you
        see who ran it, when, whether as root, and what kind of command it was. The command text,
        folders and accounts are kept private, because they would be a map of the server for
        attackers; each entry carries a fingerprint of the private record, so an auditor can later
        prove nothing was changed. Entries are kept for 31 days. Times are in your timezone.
      </p>
      <p class="text-sm">
        <span class="text-warning">Contents not recorded</span> marks a database prompt or an
        interactive program: what was typed inside it is not recorded anywhere.
      </p>
    </div>

    <div
      v-if="days.isError.value || pages.isError.value"
      role="alert"
      class="space-y-4 rounded-lg border border-border bg-ink-high/50 px-6 py-12 text-center"
    >
      <p>The server command log isn't available right now.</p>
      <Button variant="outline" @click="days.isError.value ? days.refetch() : pages.refetch()">
        Try again
      </Button>
    </div>

    <div
      v-else-if="days.isLoading.value || (date && pages.isLoading.value)"
      role="status"
      class="flex h-64 items-center justify-center rounded-lg border border-border bg-ink-high/50 text-muted-foreground"
    >
      Loading server commands...
    </div>

    <div
      v-else-if="!days.data.value?.days.length"
      role="status"
      class="flex h-64 items-center justify-center rounded-lg border border-border bg-ink-high/50 text-muted-foreground"
    >
      No commands have been logged yet.
    </div>

    <template v-else-if="first">
      <ChainStatus :chain="first.chain" :head="days.data.value.head" :retention-days="31" />

      <section
        aria-label="Filters"
        class="grid gap-4 sm:grid-cols-2 lg:grid-cols-[12rem_minmax(0,1fr)_9rem_14rem_12rem_auto] lg:items-end"
      >
        <div class="space-y-2">
          <Label for="server-commands-day">Day (UTC)</Label>
          <select id="server-commands-day" v-model="date" :class="selectClass">
            <option v-for="option in days.data.value.days" :key="option" :value="option">
              {{ dayLabel(option) }}
            </option>
          </select>
        </div>
        <div class="space-y-2">
          <Label for="server-commands-who">Who</Label>
          <select id="server-commands-who" v-model="who" :class="selectClass">
            <option value="">Everyone</option>
            <option v-for="option in whos" :key="option" :value="option">{{ option }}</option>
          </select>
        </div>
        <div class="space-y-2">
          <Label for="server-commands-kind">Show</Label>
          <select id="server-commands-kind" v-model="kind" :class="selectClass">
            <option value="">Everything</option>
            <option value="command">Commands</option>
            <option value="login">Logins</option>
            <option value="notice">Notices</option>
          </select>
        </div>
        <div class="space-y-2">
          <Label for="server-commands-category">Kind of command</Label>
          <select id="server-commands-category" v-model="category" :class="selectClass">
            <option value="">Any</option>
            <option v-for="(label, name) in CATEGORIES" :key="name" :value="name">
              {{ label }}
            </option>
          </select>
        </div>
        <div class="space-y-2">
          <Label for="server-commands-flag">Flagged</Label>
          <select id="server-commands-flag" v-model="flag" :class="selectClass">
            <option value="">Any</option>
            <option v-for="(shown, name) in FLAGS" :key="name" :value="name">
              {{ shown.label }}
            </option>
          </select>
        </div>
        <Button variant="ghost" :disabled="!isFiltered" @click="clearFilters">Clear</Button>
      </section>

      <p role="status" class="text-sm text-muted-foreground">
        {{ first.matched }} of {{ first.total }} entries match; showing the newest
        {{ entries.length }}.
      </p>

      <div
        v-if="entries.length === 0"
        role="status"
        class="space-y-4 rounded-lg border border-border bg-ink-high/50 px-6 py-12 text-center"
      >
        <p>No entries match these filters.</p>
        <Button variant="outline" :disabled="!isFiltered" @click="clearFilters">Clear filters</Button>
      </div>

      <template v-else>
        <ol class="divide-y divide-border rounded-lg border border-border bg-ink-high/50">
          <li v-for="entry in entries" :key="entry.hash" class="space-y-1 px-4 py-3">
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
              <time :datetime="entry.time" :title="entry.time" class="font-mono text-foreground">
                {{ localTime(entry.time) }}
              </time>
              <span :class="['rounded border px-1.5 text-xs uppercase tracking-wide', kindStyles[entry.kind]]">
                {{ entry.kind }}
              </span>
              <span class="text-muted-foreground">
                {{ entry.kind === 'notice' ? 'Server' : entry.who }}
              </span>
              <span
                v-if="entry.as_root"
                class="rounded border border-warning/50 px-1.5 text-xs text-warning"
              >as root</span>
            </div>
            <p v-if="entry.note" class="text-sm text-foreground">{{ entry.note }}</p>
            <div
              v-if="entry.categories.length || entry.flags.length"
              class="flex flex-wrap items-center gap-2 text-sm"
            >
              <span v-for="name in entry.categories" :key="name" class="text-foreground">
                {{ categoryLabel(name) }}
              </span>
              <span
                v-for="name in entry.flags"
                :key="name"
                :class="['rounded border px-1.5 text-xs', FLAGS[name]?.style ?? 'border-border']"
              >
                {{ FLAGS[name]?.label ?? name }}
              </span>
              <span v-if="entry.tables.length" class="font-mono text-xs text-muted-foreground">
                tables: {{ entry.tables.join(', ') }}
              </span>
            </div>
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
