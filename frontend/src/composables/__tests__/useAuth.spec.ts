import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetMe, mockLogout, mockPurge } = vi.hoisted(() => ({
  mockGetMe: vi.fn(),
  mockLogout: vi.fn(),
  mockPurge: vi.fn(async () => {}),
}))

vi.mock('@/features/auth/api', () => ({
  authApi: {
    getMe: mockGetMe,
    login: vi.fn(),
    logout: mockLogout,
    refresh: vi.fn(),
    checkAuth: vi.fn(),
  },
}))

vi.mock('@/utils/retiredApiCaches', () => ({ purgeRetiredApiCaches: mockPurge }))

import { useAuth } from '../useAuth'

describe('useAuth logout', () => {
  beforeEach(() => {
    mockLogout.mockReset()
    mockPurge.mockClear()
  })

  it.each([
    ['succeeds', () => mockLogout.mockResolvedValue(undefined)],
    ['fails', () => mockLogout.mockRejectedValue(new Error('offline'))],
  ])('purges cached API responses when the server logout %s', async (_label, arrange) => {
    arrange()
    await useAuth().logout()
    expect(mockPurge).toHaveBeenCalledTimes(1)
  })
})

describe('useAuth anonymous session restore', () => {
  beforeEach(() => {
    mockGetMe.mockReset()
    sessionStorage.clear()
  })

  it('treats an explicit null user response as anonymous without an error', async () => {
    mockGetMe.mockResolvedValue(null)

    const auth = useAuth()
    const loaded = await auth.loadUser()

    expect(loaded).toBe(false)
    expect(auth.user.value).toBeNull()
    expect(auth.error.value).toBeNull()
    expect(auth.isLoading.value).toBe(false)
  })

  it('clears local auth and MUD credential state after server-side revocation', () => {
    const auth = useAuth()
    auth.user.value = {
      accountName: 'Cwial',
      email: 'cwial@example.invalid',
      avatarUrl: null,
      characters: [],
      permissions: {
        role: 'player',
        immortalLevel: null,
        maxLevel: 1,
        canAccessImmortalForum: false,
        canAccessGodForum: false,
        guilds: [],
        canModerate: false,
        canBan: false,
        canEditPosts: false,
        canDeletePosts: false,
        canPinThreads: false,
        canLockThreads: false,
        adminPermissions: [],
      },
    }
    auth.storeMudCredentials('Cwial', 'temporary-password')

    auth.clearAuthenticatedState()

    expect(auth.user.value).toBeNull()
    expect(auth.selectedCharacter.value).toBeNull()
    expect(sessionStorage.getItem('mud_session_creds')).toBeNull()
  })
})
