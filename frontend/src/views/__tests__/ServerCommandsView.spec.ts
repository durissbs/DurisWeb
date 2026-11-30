import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref, type Ref } from 'vue'
import { mount } from '@vue/test-utils'
import type {
  ServerCommandDays,
  ServerCommandEntry,
  ServerCommandFilters,
  ServerCommandPage,
} from '@/features/serverCommands/api'

const days = {
  data: ref<ServerCommandDays>(),
  isLoading: ref(false),
  isError: ref(false),
  refetch: vi.fn(),
}
const pages = {
  data: ref<{ pages: ServerCommandPage[] }>(),
  isLoading: ref(false),
  isError: ref(false),
  hasNextPage: ref(false),
  isFetchingNextPage: ref(false),
  fetchNextPage: vi.fn(),
  refetch: vi.fn(),
}
const requested = vi.hoisted(() => ({
  date: undefined as Ref<string> | undefined,
  filters: undefined as Ref<ServerCommandFilters> | undefined,
  live: undefined as Ref<boolean> | undefined,
}))
vi.mock('@/composables/useServerCommands', () => ({
  useServerCommandDays: () => days,
  useServerCommandPages: (
    date: Ref<string>,
    filters: Ref<ServerCommandFilters>,
    live: Ref<boolean>,
  ) => {
    Object.assign(requested, { date, filters, live })
    return pages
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
    hash: String(seq).padStart(64, '0'),
    ...overrides,
  }
}

function page(
  entries: ServerCommandEntry[],
  overrides: Partial<ServerCommandPage> = {},
): ServerCommandPage {
  return {
    date: '2026-11-30',
    entries,
    total: 3,
    matched: 3,
    nextBefore: null,
    accounts: ['adamr', 'durissbs'],
    keys: ['adamr', 'aibot'],
    chain: { intact: true, startsChain: false },
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  days.data.value = {
    days: ['2026-11-30', '2026-11-29'],
    head: { seq: 3, hash: 'f'.repeat(64), time: '2026-11-30T03:00:00Z' },
  }
  days.isError.value = false
  pages.isError.value = false
  pages.hasNextPage.value = false
  pages.data.value = {
    pages: [
      page([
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
      ]),
    ],
  }
})
afterEach(() => {
  vi.useRealTimers()
})

describe('ServerCommandsView', () => {
  it('opens the newest day live and shows who ran what', async () => {
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    expect(requested.date?.value).toBe('2026-11-30')
    expect(requested.live?.value).toBe(true)
    const items = wrapper.findAll('li')
    expect(items).toHaveLength(3)
    expect(items[0].text()).toContain('adamr · adamr as root')
    expect(items[0].find('pre').text()).toBe('sudo systemctl restart auditd')
    expect(items[1].text()).toContain('durissbs · aibot')
    expect(items[1].find('pre').exists()).toBe(false)
    expect(items[2].text()).toContain('Server')
    expect(wrapper.text()).toContain('Hash chain intact.')
    expect(wrapper.text()).toContain(`Latest entry #3, hash ${'f'.repeat(64)}`)
  })

  it('sends the filters to the server, the search after a pause', async () => {
    vi.useFakeTimers()
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    await wrapper.find('#server-commands-account').setValue('adamr')
    await wrapper.find('#server-commands-kind').setValue('login')
    await wrapper.find('#server-commands-search').setValue('  git pull ')
    expect(requested.filters?.value).toEqual({ text: '', account: 'adamr', key: '', kind: 'login' })
    vi.advanceTimersByTime(300)
    expect(requested.filters?.value.text).toBe('git pull')
  })

  it('loads older entries a page at a time', async () => {
    pages.hasNextPage.value = true
    pages.data.value = { pages: [page([entry(5)], { nextBefore: 5 }), page([entry(4)])] }
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    expect(wrapper.findAll('li').map((item) => item.find('pre').text())).toEqual([
      'command 5',
      'command 4',
    ])
    const older = wrapper.findAll('button').find((button) => button.text() === 'Load older entries')
    await older?.trigger('click')
    expect(pages.fetchNextPage).toHaveBeenCalled()
  })

  it('follows a new day while watching the newest, but not after choosing an older day', async () => {
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    days.data.value = { days: ['2026-12-01', '2026-11-30', '2026-11-29'], head: null }
    await nextTick()
    expect(requested.date?.value).toBe('2026-12-01')

    await wrapper.find('#server-commands-day').setValue('2026-11-29')
    expect(requested.live?.value).toBe(false)
    days.data.value = {
      days: ['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29'],
      head: null,
    }
    await nextTick()
    expect(requested.date?.value).toBe('2026-11-29')
  })

  it('warns when the hash chain is broken or earlier days are missing', async () => {
    pages.data.value = {
      pages: [
        page([entry(1)], {
          chain: { intact: false, brokenAtLine: 4, reason: 'changed', startsChain: false },
        }),
      ],
    }
    let wrapper = mount(ServerCommandsView)
    await nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain('Hash chain broken at line 4.')

    pages.data.value = {
      pages: [
        page([entry(1)], {
          chain: {
            intact: false,
            brokenAtLine: 1,
            reason: 'earlier-days-missing',
            startsChain: true,
          },
        }),
      ],
    }
    wrapper = mount(ServerCommandsView)
    await nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain('Earlier days are missing.')
  })

  it('says when the log is unavailable', async () => {
    days.isError.value = true
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain("isn't available")
    expect(wrapper.find('ol').exists()).toBe(false)
  })
})
