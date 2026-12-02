import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref, type Ref } from 'vue'
import { mount } from '@vue/test-utils'
import type {
  ServerCommandDays,
  ServerCommandEntry,
  ServerCommandFilters,
  ServerCommandPage,
  StaffActionDays,
  StaffActionEntry,
  StaffActionFilters,
  StaffActionPage,
} from '@/features/serverCommands/api'

function query<T>() {
  return {
    data: ref<T>(),
    isLoading: ref(false),
    isError: ref(false),
    refetch: vi.fn(),
  }
}
function infinite<T>() {
  return {
    ...query<{ pages: T[] }>(),
    hasNextPage: ref(false),
    isFetchingNextPage: ref(false),
    fetchNextPage: vi.fn(),
  }
}
const shellDays = query<ServerCommandDays>()
const shellPages = infinite<ServerCommandPage>()
const staffDays = query<StaffActionDays>()
const staffPages = infinite<StaffActionPage>()
const requested = vi.hoisted(() => ({
  shellDate: undefined as Ref<string> | undefined,
  shellFilters: undefined as Ref<ServerCommandFilters> | undefined,
  shellLive: undefined as Ref<boolean> | undefined,
  staffFilters: undefined as Ref<StaffActionFilters> | undefined,
}))
vi.mock('@/composables/useServerCommands', async (original) => ({
  ...(await original<typeof import('@/composables/useServerCommands')>()),
  useServerCommandDays: () => shellDays,
  useServerCommandPages: (
    date: Ref<string>,
    filters: Ref<ServerCommandFilters>,
    live: Ref<boolean>,
  ) => {
    Object.assign(requested, { shellDate: date, shellFilters: filters, shellLive: live })
    return shellPages
  },
  useStaffActionDays: () => staffDays,
  useStaffActionPages: (_date: Ref<string>, filters: Ref<StaffActionFilters>) => {
    requested.staffFilters = filters
    return staffPages
  },
}))
import ServerCommandsView from '../ServerCommandsView.vue'

function command(seq: number, overrides: Partial<ServerCommandEntry> = {}): ServerCommandEntry {
  return {
    v: 2,
    seq,
    time: '2026-11-30T03:00:00Z',
    kind: 'command',
    who: 'Claude AI agent (aibot) · SHA256:3HMFvCvY',
    as_root: false,
    categories: ['inspect'],
    flags: [],
    tables: [],
    note: '',
    commit: 'c'.repeat(64),
    session: 7,
    prev: '0'.repeat(64),
    hash: String(seq).padStart(64, '0'),
    ...overrides,
  }
}

function shellPage(
  entries: ServerCommandEntry[],
  overrides: Partial<ServerCommandPage> = {},
): ServerCommandPage {
  return {
    date: '2026-11-30',
    entries,
    total: 3,
    matched: 3,
    nextBefore: null,
    whos: ['Claude AI agent (aibot) · SHA256:3HMFvCvY', 'adamr · SHA256:yoQn7p+1'],
    chain: { intact: true, startsChain: false },
    ...overrides,
  }
}

function action(seq: number, overrides: Partial<StaffActionEntry> = {}): StaffActionEntry {
  return {
    v: 1,
    seq,
    time: '2026-11-29T03:00:00Z',
    staff: 'Zusuk',
    command: 'where',
    category: 'lookup',
    target: 'Bob',
    args: '',
    reason: '',
    prev: '0'.repeat(64),
    hash: String(seq).padStart(64, 'a'),
    ...overrides,
  }
}

async function openShell() {
  const wrapper = mount(ServerCommandsView)
  await wrapper.find('#transparency-tab-shell').trigger('click')
  await nextTick()
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  shellDays.data.value = {
    days: ['2026-11-30', '2026-11-29'],
    head: { seq: 3, hash: 'f'.repeat(64), time: '2026-11-30T03:00:00Z' },
  }
  shellDays.isError.value = false
  shellPages.isError.value = false
  shellPages.hasNextPage.value = false
  shellPages.data.value = {
    pages: [
      shellPage([
        command(3, {
          who: 'adamr · SHA256:yoQn7p+1',
          as_root: true,
          categories: ['database-write'],
          flags: ['database-write', 'not-recorded'],
          tables: ['player_data'],
        }),
        command(2, { kind: 'login', categories: [] }),
        command(1, { kind: 'notice', who: '', categories: [], note: 'The server booted.' }),
      ]),
    ],
  }
  staffDays.data.value = {
    days: ['2026-11-29'],
    head: { seq: 2, hash: 'e'.repeat(64), time: '2026-11-29T03:00:00Z' },
    delayHours: 24,
  }
  staffDays.isError.value = false
  staffPages.isError.value = false
  staffPages.data.value = {
    pages: [
      {
        date: '2026-11-29',
        entries: [
          action(2, { command: 'snoop', category: 'watch', reason: 'petition #12' }),
          action(1, { command: 'load', category: 'change', target: '', args: 'obj 1234' }),
        ],
        total: 2,
        matched: 2,
        nextBefore: null,
        staff: ['Zusuk'],
        chain: { intact: true, startsChain: true },
      },
    ],
  }
})
afterEach(() => {
  vi.useRealTimers()
})

describe('ServerCommandsView staff actions', () => {
  it('opens on staff actions and says who did what to whom, and why', async () => {
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    expect(wrapper.find('#transparency-tab-staff').attributes('aria-selected')).toBe('true')
    const items = wrapper.findAll('li')
    expect(items).toHaveLength(2)
    expect(items[0].text()).toContain('Zusuk used snoop on Bob')
    expect(items[0].text()).toContain('Reason: petition #12')
    expect(items[1].text()).toContain('load obj 1234')
    expect(wrapper.text()).toContain('Actions appear 24 hours after they happen')
    expect(wrapper.text()).toContain(`Latest entry #2, hash ${'e'.repeat(64)}`)
  })

  it('filters by staff, kind and player name after a pause', async () => {
    vi.useFakeTimers()
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    await wrapper.find('#staff-actions-staff').setValue('Zusuk')
    await wrapper.find('#staff-actions-category').setValue('watch')
    await wrapper.find('#staff-actions-player').setValue('  Bob ')
    expect(requested.staffFilters?.value).toEqual({ staff: 'Zusuk', target: '', category: 'watch' })
    vi.advanceTimersByTime(300)
    expect(requested.staffFilters?.value.target).toBe('Bob')
  })

  it('says when the staff log is unavailable', async () => {
    staffDays.isError.value = true
    const wrapper = mount(ServerCommandsView)
    await nextTick()
    expect(wrapper.find('[role="alert"]').text()).toContain("staff action log isn't available")
  })
})

describe('ServerCommandsView server shell', () => {
  it('shows what kind of command ran, never its text', async () => {
    const wrapper = await openShell()
    expect(requested.shellDate?.value).toBe('2026-11-30')
    expect(requested.shellLive?.value).toBe(true)
    const items = wrapper.findAll('li')
    expect(items).toHaveLength(3)
    expect(items[0].text()).toContain('adamr · SHA256:yoQn7p+1')
    expect(items[0].text()).toContain('as root')
    expect(items[0].text()).toContain('Changed the database')
    expect(items[0].text()).toContain('Database changed')
    expect(items[0].text()).toContain('Contents not recorded')
    expect(items[0].text()).toContain('tables: player_data')
    expect(items[0].find('pre').exists()).toBe(false)
    expect(items[2].text()).toContain('Server')
    expect(items[2].text()).toContain('The server booted.')
    expect(wrapper.text()).toContain('Hash chain intact.')
  })

  it('sends the filters to the server', async () => {
    const wrapper = await openShell()
    await wrapper.find('#server-commands-who').setValue('adamr · SHA256:yoQn7p+1')
    await wrapper.find('#server-commands-kind').setValue('command')
    await wrapper.find('#server-commands-category').setValue('database-write')
    await wrapper.find('#server-commands-flag').setValue('player-files')
    expect(requested.shellFilters?.value).toEqual({
      who: 'adamr · SHA256:yoQn7p+1',
      kind: 'command',
      category: 'database-write',
      flag: 'player-files',
    })
  })

  it('loads older entries a page at a time', async () => {
    shellPages.hasNextPage.value = true
    shellPages.data.value = {
      pages: [shellPage([command(5)], { nextBefore: 5 }), shellPage([command(4)])],
    }
    const wrapper = await openShell()
    expect(wrapper.findAll('li')).toHaveLength(2)
    const older = wrapper.findAll('button').find((button) => button.text() === 'Load older entries')
    await older?.trigger('click')
    expect(shellPages.fetchNextPage).toHaveBeenCalled()
  })

  it('follows a new day while watching the newest, but not after choosing an older day', async () => {
    const wrapper = await openShell()
    shellDays.data.value = { days: ['2026-12-01', '2026-11-30', '2026-11-29'], head: null }
    await nextTick()
    expect(requested.shellDate?.value).toBe('2026-12-01')

    await wrapper.find('#server-commands-day').setValue('2026-11-29')
    expect(requested.shellLive?.value).toBe(false)
    shellDays.data.value = {
      days: ['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29'],
      head: null,
    }
    await nextTick()
    expect(requested.shellDate?.value).toBe('2026-11-29')
  })

  it('warns when the hash chain is broken or earlier days are missing', async () => {
    shellPages.data.value = {
      pages: [
        shellPage([command(1)], {
          chain: { intact: false, brokenAtLine: 4, reason: 'changed', startsChain: false },
        }),
      ],
    }
    let wrapper = await openShell()
    expect(wrapper.find('[role="alert"]').text()).toContain('Hash chain broken at line 4.')

    shellPages.data.value = {
      pages: [
        shellPage([command(1)], {
          chain: {
            intact: false,
            brokenAtLine: 1,
            reason: 'earlier-days-missing',
            startsChain: true,
          },
        }),
      ],
    }
    wrapper = await openShell()
    expect(wrapper.find('[role="alert"]').text()).toContain('Earlier days are missing.')
  })

  it('says when the log is unavailable', async () => {
    shellDays.isError.value = true
    const wrapper = await openShell()
    expect(wrapper.find('[role="alert"]').text()).toContain("isn't available")
    expect(wrapper.find('ol').exists()).toBe(false)
  })
})
