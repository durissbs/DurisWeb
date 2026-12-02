<script setup lang="ts">
import { ref } from 'vue'
import { DisplayHeading, IndexLabel } from '@/components/brand'
import ServerShellLog from '@/components/transparency/ServerShellLog.vue'
import StaffActionLog from '@/components/transparency/StaffActionLog.vue'

const DOCS = {
  staff: 'https://github.com/durissbs/Duris/blob/master/docs/operations/STAFF_ACTION_LOG.md',
  shell: 'https://github.com/durissbs/Duris/blob/master/docs/operations/SERVER_COMMAND_AUDIT.md',
}
const TABS = [
  { id: 'staff', label: 'Staff actions in the game' },
  { id: 'shell', label: 'Server shell' },
] as const

const tab = ref<(typeof TABS)[number]['id']>('staff')
</script>

<template>
  <div class="mx-auto max-w-6xl space-y-8">
    <header class="space-y-4">
      <IndexLabel as="p">Server transparency</IndexLabel>
      <DisplayHeading>What staff <em>do</em></DisplayHeading>
      <p class="max-w-prose text-muted-foreground">
        Two public logs, each hash-chained so an entry can't be changed or removed without it
        showing: what staff do in the game, and what is run on the server that hosts it.
      </p>
    </header>

    <div role="tablist" aria-label="Logs" class="flex flex-wrap gap-2 border-b border-border">
      <button
        v-for="option in TABS"
        :id="`transparency-tab-${option.id}`"
        :key="option.id"
        type="button"
        role="tab"
        :aria-selected="tab === option.id"
        :aria-controls="`transparency-panel-${option.id}`"
        :class="[
          '-mb-px border-b-2 px-3 py-2 text-sm',
          tab === option.id
            ? 'border-foreground text-foreground'
            : 'border-transparent text-muted-foreground hover:text-foreground',
        ]"
        @click="tab = option.id"
      >
        {{ option.label }}
      </button>
    </div>

    <section
      :id="`transparency-panel-${tab}`"
      role="tabpanel"
      :aria-labelledby="`transparency-tab-${tab}`"
      class="space-y-4"
    >
      <StaffActionLog v-if="tab === 'staff'" />
      <ServerShellLog v-else />
      <a
        :href="DOCS[tab]"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-block text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
      >
        How this log is recorded
      </a>
    </section>
  </div>
</template>
