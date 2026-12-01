<script setup lang="ts">
import { computed, ref } from 'vue'
import { Bar, Line } from 'vue-chartjs'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Legend,
  type ChartData,
  type ChartOptions,
} from 'chart.js'
import { Button } from '@/components/ui/button'
import { usePlayerActivity } from '@/composables/usePublicStatistics'
import type { FactionOverlapDays } from '@/features/publicStats/api'
import { chartTheme, heatColor } from '@/utils/chartTheme'
import { timeZoneLabel } from '@/utils/factionOverlap'
import FactionActivityView from './FactionActivityView.vue'
import FactionOverlapView from './FactionOverlapView.vue'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Tooltip, Legend)

const dayOptions: FactionOverlapDays[] = [7, 14, 30]
const days = ref<FactionOverlapDays>(30)
const { data, isLoading, isError, refetch } = usePlayerActivity(days)
const zone = timeZoneLabel()
const hours = computed(() => data.value?.hours ?? [])
const samples = computed(() => hours.value.reduce((sum, hour) => sum + hour.samples, 0))
const average = computed(() =>
  samples.value
    ? hours.value.reduce((sum, hour) => sum + hour.totalAverage * hour.samples, 0) / samples.value
    : null,
)
const peak = computed(() =>
  samples.value ? Math.max(...hours.value.map((hour) => hour.totalPeak)) : null,
)
const daily = computed(() => data.value?.accounts?.daily ?? [])
const monthly = computed(() => data.value?.accounts?.monthly ?? [])
const dailyAverage = computed(() =>
  daily.value.length
    ? daily.value.reduce((sum, row) => sum + row.uniqueAccounts, 0) / daily.value.length
    : null,
)
const latestMonth = computed(() => monthly.value.at(-1))
const formatter = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: zone,
})
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const local = computed(() => {
  const hourly = new Map<
    string,
    { samples: number; goods: number; evils: number; neutrals: number; undeads: number }
  >()
  const weekly = new Map<string, { samples: number; total: number }>()
  for (const hour of hours.value) {
    const parts = formatter.formatToParts(new Date(hour.timestamp * 1000))
    const weekday = parts.find((part) => part.type === 'weekday')?.value ?? ''
    const label =
      (parts.find((part) => part.type === 'hour')?.value ?? '') +
      ':' +
      (parts.find((part) => part.type === 'minute')?.value ?? '')
    const item = hourly.get(label) ?? { samples: 0, goods: 0, evils: 0, neutrals: 0, undeads: 0 }
    item.samples += hour.samples
    item.goods += hour.goodsAverage * hour.samples
    item.evils += hour.evilsAverage * hour.samples
    item.neutrals += hour.neutralsAverage * hour.samples
    item.undeads += hour.undeadsAverage * hour.samples
    hourly.set(label, item)
    const key = weekday + ' ' + label
    const cell = weekly.get(key) ?? { samples: 0, total: 0 }
    cell.samples += hour.samples
    cell.total += hour.totalAverage * hour.samples
    weekly.set(key, cell)
  }
  // Preserve the normal 24-hour axis at the most recent observed offset.
  // Additional historical shifted starts remain visible across DST changes.
  const latest = hours.value.reduce<(typeof hours.value)[number] | undefined>(
    (last, hour) => (!last || hour.timestamp > last.timestamp ? hour : last),
    undefined,
  )
  const labels = new Set(hourly.keys())
  if (latest) {
    const minute =
      formatter
        .formatToParts(new Date(latest.timestamp * 1000))
        .find((part) => part.type === 'minute')?.value ?? '00'
    for (let hour = 0; hour < 24; hour++) {
      labels.add(String(hour).padStart(2, '0') + ':' + minute)
    }
  }
  return { hourly, weekly, labels: [...labels].sort() }
})
const heatMax = computed(() =>
  Math.max(1, ...[...local.value.weekly.values()].map((cell) => cell.total / cell.samples)),
)

function cellValue(day: string, label: string): number | null {
  const cell = local.value.weekly.get(day + ' ' + label)
  return cell ? cell.total / cell.samples : null
}

function cellColor(day: string, label: string): string {
  const value = cellValue(day, label)
  return value === null ? chartTheme.noData : heatColor(value / heatMax.value)
}

const dailyChart = computed<ChartData<'line'>>(() => {
  const cutoff = data.value ? Date.parse(data.value.publishedBefore) : 0
  const labels = Array.from({ length: days.value }, (_, i) =>
    new Date(cutoff - (days.value - i) * 86400000).toISOString().slice(0, 10),
  )
  const byDay = new Map(daily.value.map((row) => [row.period, row]))
  return {
    labels,
    datasets: [
      {
        label: 'Unique accounts with recorded mortal entry',
        data: labels.map((label) => byDay.get(label)?.uniqueAccounts ?? null),
        borderColor: chartTheme.series[0],
        backgroundColor: chartTheme.series[0],
        spanGaps: false,
      },
    ],
  }
})
const monthlyChart = computed<ChartData<'bar'>>(() => ({
  labels: monthly.value.map((row) => row.period + (row.partial ? ' *' : '')),
  datasets: [
    {
      label: 'Unique accounts per UTC month',
      data: monthly.value.map((row) => row.uniqueAccounts),
      backgroundColor: chartTheme.series[1],
    },
  ],
}))
const hourlyChart = computed<ChartData<'bar'>>(() => ({
  labels: local.value.labels,
  datasets: (
    [
      ['goods', 'Good', chartTheme.faction.good],
      ['evils', 'Evil', chartTheme.faction.evil],
      ['neutrals', 'Neutral', chartTheme.faction.neutral],
      ['undeads', 'Undead', chartTheme.faction.undead],
    ] as const
  ).map(([key, label, color]) => ({
    label,
    backgroundColor: color,
    data: local.value.labels.map((hour) => {
      const item = local.value.hourly.get(hour)
      return item ? item[key] / item.samples : null
    }),
  })),
}))
const lineOptions: ChartOptions<'line'> = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { labels: { color: chartTheme.muted } } },
  scales: {
    x: { ticks: { color: chartTheme.muted }, grid: { color: chartTheme.grid } },
    y: { beginAtZero: true, ticks: { color: chartTheme.muted }, grid: { color: chartTheme.grid } },
  },
}
const barOptions: ChartOptions<'bar'> = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { labels: { color: chartTheme.muted } } },
  scales: {
    x: { ticks: { color: chartTheme.muted }, grid: { color: chartTheme.grid } },
    y: { beginAtZero: true, ticks: { color: chartTheme.muted }, grid: { color: chartTheme.grid } },
  },
}
</script>

<template>
  <main class="container mx-auto px-4 py-8 space-y-8">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-4xl md:text-5xl text-foreground">Player Activity</h1>
        <p class="mt-2 text-muted-foreground">
          Historical activity and faction balance. Complete UTC days appear after a minimum 24-hour delay.
        </p>
        <p v-if="data" class="text-sm text-muted-foreground">
          Published before {{ data.publishedBefore.slice(0, 10) }} (UTC, exclusive).
        </p>
      </div>
      <div role="group" aria-label="Reporting period" class="flex gap-1">
        <Button
          v-for="option in dayOptions"
          :key="option"
          :variant="days === option ? 'default' : 'outline'"
          :aria-pressed="days === option"
          @click="days = option"
        >
          {{ option }} days
        </Button>
      </div>
    </header>
    <div v-if="isError" role="alert" class="border border-border p-6">
      Unable to load player activity.
      <Button variant="outline" @click="refetch()">Try again</Button>
    </div>
    <p v-else-if="isLoading" role="status" class="text-muted-foreground">Loading player activity…</p>
    <template v-else-if="data">
      <section aria-label="Summary" class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="border border-border bg-card p-4">
          <p class="index-label">Latest recorded month</p>
          <p class="font-display text-4xl">{{ latestMonth?.uniqueAccounts ?? '—' }}</p>
          <p class="text-sm text-muted-foreground">{{ latestMonth?.period ?? 'No account history' }}{{ latestMonth?.partial ? ' (coverage unverified)' : '' }} · unique accounts</p>
        </div>
        <div class="border border-border bg-card p-4">
          <p class="index-label">Mean recorded accounts per observed day</p>
          <p class="font-display text-4xl">{{ dailyAverage?.toFixed(1) ?? '—' }}</p>
          <p class="text-sm text-muted-foreground">{{ daily.length }} of {{ data.days }} days with recorded identities (coverage unverified)</p>
        </div>
        <div class="border border-border bg-card p-4">
          <p class="index-label">Peak concurrent players</p>
          <p class="font-display text-4xl">{{ peak ?? '—' }}</p>
        </div>
        <div class="border border-border bg-card p-4">
          <p class="index-label">Average concurrent players</p>
          <p class="font-display text-4xl">{{ average?.toFixed(1) ?? '—' }}</p>
        </div>
      </section>
      <section aria-label="Account activity" class="space-y-4">
        <h2 class="text-3xl">Unique accounts</h2>
        <p class="text-sm text-muted-foreground">
          Counts distinct accounts entering the game as mortals, not characters or sessions.
          Counts are lower bounds from retained records, not verified totals. Gaps are unknown, not zero.
          * denotes unverified coverage, including partial months. The mean excludes unknown days; it is not a full-window daily average. Long-running sessions without a new entry are not counted again.
        </p>
        <p v-if="!data.accounts" role="status">Account history is temporarily unavailable.</p>
        <p v-else-if="!daily.length && !monthly.length" role="status">No published account history yet.</p>
        <div v-else class="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div class="border border-border bg-card p-4 min-w-0">
            <h3 class="text-xl mb-2">Daily unique accounts (UTC)</h3>
            <p v-if="!daily.length">No recorded identities in this window.</p>
            <div v-else class="h-64"><Line :data="dailyChart" :options="lineOptions" role="img" aria-label="Daily unique accounts" /></div>
            <details v-if="daily.length" class="mt-2 text-sm">
              <summary>Daily values</summary>
              <p v-for="row in daily" :key="row.period">{{ row.period }}: {{ row.uniqueAccounts }}{{ row.partial ? ' (coverage unverified)' : '' }}</p>
            </details>
          </div>
          <div class="border border-border bg-card p-4 min-w-0">
            <h3 class="text-xl mb-2">Monthly unique accounts (UTC)</h3>
            <p v-if="!monthly.length">No recorded monthly history.</p>
            <div v-else class="h-64"><Bar :data="monthlyChart" :options="barOptions" role="img" aria-label="Monthly unique accounts" /></div>
            <details v-if="monthly.length" class="mt-2 text-sm">
              <summary>Monthly values</summary>
              <p v-for="row in monthly" :key="row.period">{{ row.period }}: {{ row.uniqueAccounts }}{{ row.partial ? ' (coverage unverified)' : '' }}</p>
            </details>
          </div>
        </div>
      </section>
      <section class="space-y-3">
        <h2 class="text-3xl">Average concurrent players by hour</h2>
        <p class="text-sm text-muted-foreground">Local hour-bucket starts ({{ zone }}), weighted by recorded samples; all four factions.</p>
        <div v-if="hours.length" class="border border-border bg-card p-4 h-80">
          <Bar :data="hourlyChart" :options="barOptions" role="img" aria-label="Average concurrent players by local hour and faction" />
        </div>
        <p v-else role="status">No published population samples.</p>
      </section>
      <section v-if="hours.length" class="space-y-3">
        <h2 class="text-3xl">Weekly activity heatmap</h2>
        <p class="text-sm text-muted-foreground">Average total concurrent players by local weekday and hour-bucket start. Dashes mean no samples.</p>
        <div class="overflow-x-auto border border-border bg-card p-2">
          <table class="w-full text-center text-xs whitespace-nowrap">
            <thead><tr><th scope="col" class="p-1">Day</th><th v-for="label in local.labels" :key="label" scope="col" class="p-1">{{ label }}</th></tr></thead>
            <tbody>
              <tr v-for="day in weekdays" :key="day">
                <th scope="row" class="p-1">{{ day }}</th>
                <td v-for="label in local.labels" :key="label" class="p-1" :style="{ backgroundColor: cellColor(day, label) }">
                  {{ cellValue(day, label)?.toFixed(1) ?? '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
    <FactionOverlapView embedded :reporting-days="days" />
    <FactionActivityView embedded />
  </main>
</template>
