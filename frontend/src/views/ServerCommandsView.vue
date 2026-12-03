<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { DisplayHeading, IndexLabel } from '@/components/brand'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useServerCommandDays, useServerCommandPages } from '@/composables/useServerCommands'
import type {
  ServerCommandEntry,
  ServerCommandFilters,
  ServerCommandKind,
} from '@/features/serverCommands/api'

const DOCS_URL =
  'https://github.com/durissbs/Duris/blob/master/docs/operations/SERVER_COMMAND_AUDIT.md'
const SEARCH_DELAY_MS = 300
const selectClass =
  'flex h-9 w-full rounded-md border border-input bg-ink-sunken px-3 py-1 text-base text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm'

const days = useServerCommandDays()
const date = ref('')
// Open the newest day, and keep following it when a new UTC day starts while
// the page is open, unless the visitor chose an older day.
watch(
  () => days.data.value?.days,
  (available, previous) => {
    const newest = available?.[0]
    if (!newest) return
    if (!date.value || date.value === previous?.[0] || !available.includes(date.value))
      date.value = newest
  },
  { immediate: true },
)
const live = computed(() => date.value !== '' && date.value === days.data.value?.days[0])

const search = ref('')
const searchText = ref('')
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    searchText.value = value.trim()
  }, SEARCH_DELAY_MS)
})
onUnmounted(() => clearTimeout(searchTimer))
const account = ref('')
const key = ref('')
const kind = ref<ServerCommandKind | ''>('')
const filters = computed<ServerCommandFilters>(() => ({
  text: searchText.value,
  account: account.value,
  key: key.value,
  kind: kind.value,
}))
const isFiltered = computed(() => !!(search.value || account.value || key.value || kind.value))

const pages = useServerCommandPages(date, filters, live)
const first = computed(() => pages.data.value?.pages[0])
const entries = computed<ServerCommandEntry[]>(
  () => pages.data.value?.pages.flatMap((page) => page.entries) ?? [],
)
const accounts = computed(() => withSelected(first.value?.accounts ?? [], account.value))
const keys = computed(() => withSelected(first.value?.keys ?? [], key.value))
const head = computed(() => days.data.value?.head)

/** Keeps the current choice listed even on a day where it does not occur. */
function withSelected(options: string[], selected: string): string[] {
  return selected && !options.includes(selected) ? [...options, selected].sort() : options
}

function clearFilters() {
  search.value = ''
  searchText.value = ''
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
        with which key, and what they ran, including the lines of shell scripts and commands run by
        staff and AI agents. Secrets are replaced with
        <code class="font-mono text-foreground">[secret:…]</code> tags, the same tag each time the
        same secret is used. Entries are kept for 31 days. Times are in your timezone. Only
        accounts granted the View Server Commands permission can see this page.
      </p>
      <p class="max-w-prose text-sm text-muted-foreground">
        Not shown: what programs other than shells start (such as the compiler under
        <code class="font-mono">make</code>), what is typed inside interactive programs such as
        <code class="font-mono">mysql</code>, and the contents of copied files.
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
      <p
        v-if="first.chain.intact"
        role="status"
        class="rounded-lg border border-success/40 bg-ink-high/50 px-4 py-3 text-sm"
      >
        <span class="text-success">Hash chain intact.</span>
        Every entry on this day links to the one before it, so none has been changed or removed.
        <template v-if="first.chain.startsChain">
          This is the oldest day kept; its first entry links to a day already deleted after 31 days.
        </template>
      </p>
      <p v-else role="alert" class="rounded-lg border border-danger/50 bg-ink-high/50 px-4 py-3 text-sm">
        <template v-if="first.chain.reason === 'earlier-days-missing'">
          <span class="text-danger">Earlier days are missing.</span>
          This day's first entry links to a day that was deleted before the end of the 31-day
          retention.
        </template>
        <template v-else>
          <span class="text-danger">Hash chain broken at line {{ first.chain.brokenAtLine }}.</span>
          An entry on this day was changed or removed after it was written.
        </template>
      </p>
      <p v-if="head" class="text-xs text-muted-foreground">
        Latest entry #{{ head.seq }}, hash
        <code class="font-mono break-all text-foreground">{{ head.hash }}</code>. Note it to check
        later that nothing before it was rewritten.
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
            maxlength="200"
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
              <span class="text-muted-foreground">{{ who(entry) }}</span>
              <span v-if="entry.cwd" class="font-mono text-xs text-muted-foreground">in {{ entry.cwd }}</span>
            </div>
            <pre
              v-if="entry.command"
              class="whitespace-pre-wrap break-all font-mono text-sm text-foreground"
            >{{ entry.command }}</pre>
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
