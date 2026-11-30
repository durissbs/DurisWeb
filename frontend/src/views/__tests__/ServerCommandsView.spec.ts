import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref, type Ref } from 'vue'
import { mount } from '@vue/test-utils'
import type { ServerCommandDay, ServerCommandEntry } from '@/features/serverCommands/api'

const days = {
  data: ref<{ days: string[] }>(),
  isLoading: ref(false),
  isError: ref(false),
  refetch: vi.fn(),
}
const day = {
  data: ref<ServerCommandDay>(),
  isLoading: ref(false),
  isError: ref(false),
  refetch: vi.fn(),
}
const requested = vi.hoisted(() => ({ date: undefined as Ref<string> | undefined }))
vi.mock('@/composables/useServerCommands', () => ({
  useServerCommandDays: () => days,
  useServerCommandDay: (date: Ref<string>) => {
    requested.date = date
    return day
  },
}))
import ServerCommandsView from '../ServerCommandsView.vue'

function entry(seq: number, overrides: Partial<ServerCommandEntry> = {}): ServerCommandEntry {
  return {
    seq,
    time: '2026-11-30T03:00:00Z',
    kind: 'command',
    account: 'durissbs',
    key: 'aibot',
    user: 'durissbs',
    cwd: '/home/durissbs',
    command: `command ${seq}`,
    session: 7,
    prev: '0'.repeat(64),
    hash: '1'.repeat(64),
    ...overrides,
  }
}

function serve(
  entries: ServerCommandEntry[],
  chain: ServerCommandDay['chain'] = { intact: true, startsChain: false },
) {
  day.data.value = { date: '2026-11-30', entries, total: entries.length, chain }
}

beforeEach(() => {
  days.data.value = { days: ['2026-11-30', '2026-11-29'] }
  days.isError.value = false
  day.isError.value = false
  serve([
    entry(3, {
      command: 'sudo systemctl restart auditd',
      user: 'root',
      account: 'adamr',
      key: 'adamr',
    }),
    entry(2, { kind: 'login', command: '', cwd: '', user: '' }),
    entry(1, {
      kind: 'notice',
      command: 'The server booted.',
      account: '',
      key: '',
      user: '',
      cwd: '',
    }),
  ])
})

describe('ServerCommandsView', () => {
  it('opens the newest day and shows who ran what', async () => {
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    expect(requested.date?.value).toBe('2026-11-30')
    const items = wrapper.findAll('li')
    expect(items).toHaveLength(3)
    expect(items[0].text()).toContain('adamr · adamr as root')
    expect(items[0].find('pre').text()).toBe('sudo systemctl restart auditd')
    expect(items[1].text()).toContain('durissbs · aibot')
    expect(items[1].find('pre').exists()).toBe(false)
    expect(items[2].text()).toContain('Server')
    expect(wrapper.text()).toContain('Hash chain intact.')
  })

  it('filters by account, kind and text', async () => {
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    await wrapper.find('#server-commands-account').setValue('adamr')
    expect(wrapper.findAll('li')).toHaveLength(1)
    await wrapper.find('#server-commands-account').setValue('')
    await wrapper.find('#server-commands-kind').setValue('login')
    expect(wrapper.findAll('li')).toHaveLength(1)
    await wrapper.find('#server-commands-kind').setValue('')
    await wrapper.find('#server-commands-search').setValue('BOOTED')
    expect(wrapper.findAll('li')).toHaveLength(1)
    expect(wrapper.text()).toContain('Showing 1 of 3 entries')
  })

  it('warns when the hash chain is broken', async () => {
    serve([entry(1)], { intact: false, brokenAtLine: 4, startsChain: false })
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain('Hash chain broken at line 4.')
  })

  it('says when the log is unavailable', async () => {
    days.isError.value = true
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain("isn't available")
    expect(wrapper.find('ol').exists()).toBe(false)
  })
})
