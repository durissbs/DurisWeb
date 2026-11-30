<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { DisplayHeading, IndexLabel } from '@/components/brand'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useServerCommandDay, useServerCommandDays } from '@/composables/useServerCommands'
import type { ServerCommandEntry, ServerCommandKind } from '@/features/serverCommands/api'

const DOCS_URL =
  'https://github.com/durissbs/Duris/blob/master/docs/operations/SERVER_COMMAND_AUDIT.md'
const selectClass =
  'flex h-9 w-full rounded-md border border-input bg-ink-sunken px-3 py-1 text-base text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm'

const days = useServerCommandDays()
const date = ref('')
watch(
  () => days.data.value?.days,
  (available) => {
    if (available?.length && !available.includes(date.value)) date.value = available[0]
  },
  { immediate: true },
)
const day = useServerCommandDay(date)

const search = ref('')
const account = ref('')
const key = ref('')
const kind = ref<ServerCommandKind | ''>('')

const entries = computed<ServerCommandEntry[]>(() => day.data.value?.entries ?? [])
const accounts = computed(() => distinct(entries.value.map((entry) => entry.account)))
const keys = computed(() => distinct(entries.value.map((entry) => entry.key)))
const isFiltered = computed(() => !!(search.value || account.value || key.value || kind.value))
const visible = computed(() => {
  const text = search.value.trim().toLowerCase()
  return entries.value.filter(
    (entry) =>
      (!account.value || entry.account === account.value) &&
      (!key.value || entry.key === key.value) &&
      (!kind.value || entry.kind === kind.value) &&
      (!text || `${entry.command} ${entry.cwd}`.toLowerCase().includes(text)),
  )
})

function distinct(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort()
}

function clearFilters() {
  search.value = ''
  account.value = ''
  key.value = ''
  kind.value = ''
}

function localTime(time: string): string {
  return new Date(time).toLocaleTimeString()
}

function dayLabel(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

function who(entry: ServerCommandEntry): string {
  if (entry.kind === 'notice') return 'Server'
  const runAs = entry.user && entry.user !== entry.account ? ` as ${entry.user}` : ''
  return `${entry.account} · ${entry.key}${runAs}`
}

const kindStyles: Record<ServerCommandKind, string> = {
  command: 'border-border text-muted-foreground',
  login: 'border-success/50 text-success',
  notice: 'border-warning/50 text-warning',
}
</script>

<template>
  <div class="mx-auto max-w-6xl space-y-8">
    <header class="space-y-4">
      <IndexLabel as="p">Server transparency</IndexLabel>
      <DisplayHeading>Server <em>commands</em></DisplayHeading>
      <p class="max-w-prose text-muted-foreground">
        Every command run on the game server's shell appears here as it happens: who logged in,
        with which key, and what they ran, including staff and AI agents. Secrets are replaced with
        <code class="font-mono text-foreground">[secret:…]</code> tags, the same tag each time the
        same secret is used. Entries are kept for 31 days. Times are in your timezone.
      </p>
      <a
        :href="DOCS_URL"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-block text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
      >
        How the log is recorded
      </a>
    </header>

    <div
      v-if="days.isError.value || day.isError.value"
      role="alert"
      class="space-y-4 rounded-lg border border-border bg-ink-high/50 px-6 py-12 text-center"
    >
      <p>The server command log isn't available right now.</p>
      <Button variant="outline" @click="days.isError.value ? days.refetch() : day.refetch()">
        Try again
      </Button>
    </div>

    <div
      v-else-if="days.isLoading.value || day.isLoading.value"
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

    <template v-else-if="day.data.value">
      <p
        v-if="day.data.value.chain.intact"
        role="status"
        class="rounded-lg border border-success/40 bg-ink-high/50 px-4 py-3 text-sm"
      >
        <span class="text-success">Hash chain intact.</span>
        Every entry on this day links to the one before it, so none has been changed or removed.
        <template v-if="day.data.value.chain.startsChain">
          This is the oldest day kept; its first entry links to a day already deleted.
        </template>
      </p>
      <p v-else role="alert" class="rounded-lg border border-danger/50 bg-ink-high/50 px-4 py-3 text-sm">
        <span class="text-danger">Hash chain broken at line {{ day.data.value.chain.brokenAtLine }}.</span>
        An entry on this day was changed or removed after it was written.
      </p>

      <section
        aria-label="Filters"
        class="grid gap-4 sm:grid-cols-2 lg:grid-cols-[12rem_minmax(0,1fr)_10rem_10rem_9rem_auto] lg:items-end"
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
          <Label for="server-commands-search">Search commands</Label>
          <Input
            id="server-commands-search"
            v-model="search"
            type="search"
            autocomplete="off"
            placeholder="e.g. git pull, systemctl"
          />
        </div>
        <div class="space-y-2">
          <Label for="server-commands-account">Account</Label>
          <select id="server-commands-account" v-model="account" :class="selectClass">
            <option value="">All accounts</option>
            <option v-for="option in accounts" :key="option" :value="option">{{ option }}</option>
          </select>
        </div>
        <div class="space-y-2">
          <Label for="server-commands-key">Key</Label>
          <select id="server-commands-key" v-model="key" :class="selectClass">
            <option value="">All keys</option>
            <option v-for="option in keys" :key="option" :value="option">{{ option }}</option>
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
        <Button variant="ghost" :disabled="!isFiltered" @click="clearFilters">Clear</Button>
      </section>

      <p role="status" class="text-sm text-muted-foreground">
        Showing {{ visible.length }} of {{ day.data.value.total }} entries
        <template v-if="day.data.value.total > entries.length">
          (only the newest {{ entries.length }} are listed)
        </template>
      </p>

      <div
        v-if="visible.length === 0"
        role="status"
        class="space-y-4 rounded-lg border border-border bg-ink-high/50 px-6 py-12 text-center"
      >
        <p>No entries match these filters.</p>
        <Button variant="outline" :disabled="!isFiltered" @click="clearFilters">Clear filters</Button>
      </div>

      <ol v-else class="divide-y divide-border rounded-lg border border-border bg-ink-high/50">
        <li v-for="entry in visible" :key="entry.seq" class="space-y-1 px-4 py-3">
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
            <time :datetime="entry.time" :title="entry.time" class="font-mono text-foreground">
              {{ localTime(entry.time) }}
            </time>
            <span :class="['rounded border px-1.5 text-xs uppercase tracking-wide', kindStyles[entry.kind]]">
              {{ entry.kind }}
            </span>
            <span class="text-muted-foreground">{{ who(entry) }}</span>
            <span v-if="entry.cwd" class="font-mono text-xs text-muted-foreground">in {{ entry.cwd }}</span>
          </div>
          <pre
            v-if="entry.command"
            class="whitespace-pre-wrap break-all font-mono text-sm text-foreground"
          >{{ entry.command }}</pre>
        </li>
      </ol>
    </template>
  </div>
</template>
