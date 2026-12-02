<script setup lang="ts">
import type { ChainHead, ChainStatus } from '@/features/serverCommands/api'

defineProps<{
  chain: ChainStatus
  head: ChainHead | null | undefined
  retentionDays: number
}>()
</script>

<template>
  <p
    v-if="chain.intact"
    role="status"
    class="rounded-lg border border-success/40 bg-ink-high/50 px-4 py-3 text-sm"
  >
    <span class="text-success">Hash chain intact.</span>
    Every entry on this day links to the one before it, so none has been changed or removed.
    <template v-if="chain.startsChain">
      This is the oldest day kept; its first entry starts the chain or links to a day already
      deleted after {{ retentionDays }} days.
    </template>
  </p>
  <p v-else role="alert" class="rounded-lg border border-danger/50 bg-ink-high/50 px-4 py-3 text-sm">
    <template v-if="chain.reason === 'earlier-days-missing'">
      <span class="text-danger">Earlier days are missing.</span>
      This day's first entry links to a day that was deleted before the end of the
      {{ retentionDays }}-day retention.
    </template>
    <template v-else>
      <span class="text-danger">Hash chain broken at line {{ chain.brokenAtLine }}.</span>
      An entry on this day was changed or removed after it was written.
    </template>
  </p>
  <p v-if="head" class="text-xs text-muted-foreground">
    Latest entry #{{ head.seq }}, hash
    <code class="font-mono break-all text-foreground">{{ head.hash }}</code>. Note it to check
    later that nothing before it was rewritten.
  </p>
</template>
