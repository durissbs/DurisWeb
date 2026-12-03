import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const isAuthenticated = ref(true)
const isOverlord = ref(false)
const permissions = ref({ immortalLevel: 0 })
const hasPermission = vi.fn()
vi.mock('@/composables/useAuth', () => ({
  useAuth: () => ({ isAuthenticated, isOverlord, permissions, hasPermission, loadUser: vi.fn() }),
}))
vi.mock('@/features/profile/api', () => ({ profileApi: {} }))
vi.mock('@/features/wiki/api', () => ({ wikiApi: {} }))
const { default: router } = await import('../index')
// Exercise the real navigation guards without mounting unrelated route views.
for (const route of router.getRoutes()) {
  if (route.components) route.components.default = { template: '<div />' }
}

beforeEach(async () => {
  await router.push('/')
  isAuthenticated.value = true
  permissions.value.immortalLevel = 0
  hasPermission.mockReset().mockImplementation((key) => key === 'view_server_commands')
})

describe('Server command log navigation authorization', () => {
  it.each([0, 57])('admits a granted account at immortal level %s', async (level) => {
    permissions.value.immortalLevel = level
    await router.push('/server-commands')
    expect(router.currentRoute.value.name).toBe('server-commands')
  })

  it('sends the old admin address to the page', async () => {
    await router.push('/admin/server-commands')
    expect(router.currentRoute.value.name).toBe('server-commands')
  })

  it('rejects a signed-in account without the permission, even an immortal', async () => {
    permissions.value.immortalLevel = 60
    hasPermission.mockReturnValue(false)
    await router.push('/server-commands')
    expect(router.currentRoute.value.name).toBe('forbidden')
  })

  it('sends an anonymous visitor to login', async () => {
    isAuthenticated.value = false
    await router.push('/server-commands')
    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query.redirect).toBe('/server-commands')
  })
})
