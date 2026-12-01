import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, type Ref } from 'vue'
import { mount } from '@vue/test-utils'
import type { FactionOverlapDays, PlayerActivity } from '@/features/publicStats/api'

const state = {
  data: ref<PlayerActivity>(),
  isLoading: ref(false),
  isError: ref(false),
  refetch: vi.fn(),
}
const requested = vi.hoisted(() => ({
  days: undefined as Ref<FactionOverlapDays> | undefined,
}))
vi.mock('@/composables/usePublicStatistics', () => ({
  usePlayerActivity: (days: Ref<FactionOverlapDays>) => {
    requested.days = days
    return state
  },
}))
vi.mock('vue-chartjs', () => ({
  Line: { name: 'Line', props: ['data', 'options'], template: '<div data-testid="line" />' },
  Bar: { name: 'Bar', props: ['data', 'options'], template: '<div data-testid="bar" />' },
}))
vi.mock('../FactionActivityView.vue', () => ({
  default: { template: '<div data-testid="daily-faction" />' },
}))
vi.mock('../FactionOverlapView.vue', () => ({
  default: {
    props: ['reportingDays'],
    template: '<div data-testid="overlap">{{ reportingDays }}</div>',
  },
}))
vi.mock('@/utils/factionOverlap', () => ({ timeZoneLabel: () => 'Australia/Lord_Howe' }))
import PlayerActivityView from '../PlayerActivityView.vue'

let wrapper: ReturnType<typeof mount>
beforeEach(() => {
  vi.clearAllMocks()
  state.isLoading.value = false
  state.isError.value = false
  state.data.value = {
    days: 30,
    publishedBefore: '2026-10-17T00:00:00.000Z',
    hours: [
      {
        timestamp: 1792191600,
        samples: 2,
        totalPeak: 12,
        totalAverage: 10,
        goodsAverage: 5,
        evilsAverage: 3,
        neutralsAverage: 1,
        undeadsAverage: 1,
      },
      {
        timestamp: 1792188000,
        samples: 1,
        totalPeak: 4,
        totalAverage: 4,
        goodsAverage: 2,
        evilsAverage: 2,
        neutralsAverage: 0,
        undeadsAverage: 0,
      },
    ],
    accounts: {
      daily: [{ period: '2026-10-16', uniqueAccounts: 3, partial: true }],
      monthly: [{ period: '2026-10', uniqueAccounts: 9, partial: true }],
    },
  }
})
afterEach(() => wrapper?.unmount())

describe('Player Activity dashboard', () => {
  it('shows weighted concurrent averages, partial account history and the publication policy', () => {
    wrapper = mount(PlayerActivityView)
    const summary = wrapper.get('[aria-label="Summary"]').text()
    expect(summary).toContain('8.0')
    expect(summary).toContain('12')
    expect(summary).toContain('9')
    expect(summary).toContain('coverage unverified')
    expect(summary).toContain('1 of 30 days with recorded identities')
    expect(summary).toContain('Mean recorded accounts per observed day')
    expect(wrapper.text()).toContain('minimum 24-hour delay')
    expect(wrapper.find('[data-testid="daily-faction"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="overlap"]').text()).toBe('30')
    const chart = wrapper.getComponent({ name: 'Line' }).props('data')
    expect(chart.datasets[0].data).toHaveLength(30)
    expect(chart.datasets[0].data.slice(0, 29)).toEqual(Array(29).fill(null))
    expect(chart.datasets[0].data[29]).toBe(3)
  })

  it('keeps all 24 hour positions and historical shifted offsets, with missing cells as dashes', () => {
    const activity = state.data.value
    if (!activity?.hours[0]) throw new Error('missing fixture')
    activity.hours.push({
      ...activity.hours[0],
      timestamp: Date.parse('2026-10-02T00:00:00Z') / 1000,
    })
    wrapper = mount(PlayerActivityView)
    const headings = wrapper.findAll('table thead th').map((cell) => cell.text())
    expect(headings).toHaveLength(26)
    expect(headings).toContain('10:30')
    expect(headings).toContain('11:00')
    expect(wrapper.findAll('table tbody td').some((cell) => cell.text() === '—')).toBe(true)
  })

  it('shares the selected reporting window with overlap', async () => {
    wrapper = mount(PlayerActivityView)
    await wrapper.get('[aria-label="Reporting period"] button').trigger('click')
    expect(requested.days?.value).toBe(7)
    expect(wrapper.get('[data-testid="overlap"]').text()).toBe('7')
  })

  it('retains population and faction charts when account history is unavailable', () => {
    if (!state.data.value) throw new Error('missing fixture')
    state.data.value.accounts = null
    wrapper = mount(PlayerActivityView)
    expect(wrapper.text()).toContain('Account history is temporarily unavailable')
    expect(wrapper.get('[aria-label="Summary"]').text()).toContain('8.0')
    expect(wrapper.find('[data-testid="overlap"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="line"]').exists()).toBe(false)
  })

  it('offers retry on a failed request', async () => {
    state.isError.value = true
    wrapper = mount(PlayerActivityView)
    await wrapper.get('[role="alert"] button').trigger('click')
    expect(state.refetch).toHaveBeenCalledOnce()
  })
})
