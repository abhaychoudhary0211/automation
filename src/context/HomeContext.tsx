import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Automation, Device, Home, Room } from '@/types'
import { useAuthUser } from '@/hooks/useAuthUser'
import { ApiError, formatErrorMessage } from '@/lib/apiClient'
import { subscribeHomes } from '@/services/homes'
import { subscribeRooms } from '@/services/rooms'
import { subscribeDevices, updateDeviceState } from '@/services/devices'
import { setAutomationEnabled, subscribeAutomations } from '@/services/automations'

function formatErr(e: unknown, fallback: string) {
  if (e instanceof ApiError && e.missing?.length) {
    return `Missing server configuration: ${e.missing.join(', ')}. See docs/FIREBASE_CLERK.md`
  }
  return formatErrorMessage(e, fallback)
}

interface HomeContextValue {
  homes: Home[]
  activeHome: Home | null
  setActiveHomeId: (id: string) => void
  rooms: Room[]
  devices: Device[]
  automations: Automation[]
  loading: boolean
  error: string | null
  toggleDevicePower: (device: Device) => Promise<void>
  patchDevice: (device: Device, patch: Partial<Device['state']>) => Promise<void>
  toggleAutomation: (automation: Automation) => Promise<void>
  refreshDemo: () => void
}

const HomeContext = createContext<HomeContextValue | null>(null)

export function HomeProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuthUser()
  const [homes, setHomes] = useState<Home[]>([])
  const [activeHomeId, setActiveHomeId] = useState<string | null>(null)
  const [rooms, setRooms] = useState<Room[]>([])
  const [devices, setDevices] = useState<Device[]>([])
  const [automations, setAutomations] = useState<Automation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!userId) return
    setLoading(true)
    const unsub = subscribeHomes(
      userId,
      (data) => {
        setHomes(data)
        setActiveHomeId((prev) => prev ?? data[0]?.id ?? null)
        setLoading(false)
      },
      (err) => {
        setError(formatErr(err, 'Failed to load homes'))
        setLoading(false)
      },
    )
    return unsub
  }, [userId, tick])

  const activeHome = useMemo(
    () => homes.find((h) => h.id === activeHomeId) ?? homes[0] ?? null,
    [homes, activeHomeId],
  )

  useEffect(() => {
    if (!activeHome) {
      setRooms([])
      setDevices([])
      setAutomations([])
      return
    }

    const u1 = subscribeRooms(activeHome.id, setRooms, (e) => setError(e.message))
    const u2 = subscribeDevices(activeHome.id, setDevices, (e) => setError(e.message))
    const u3 = subscribeAutomations(activeHome.id, setAutomations, (e) => setError(e.message))
    return () => {
      u1()
      u2()
      u3()
    }
  }, [activeHome, tick])

  const patchDevice = useCallback(
    async (device: Device, patch: Partial<Device['state']>) => {
      if (!userId) return
      setDevices((prev) =>
        prev.map((d) =>
          d.id === device.id ? { ...d, state: { ...d.state, ...patch }, updatedAt: Date.now() } : d,
        ),
      )
      try {
        const updated = await updateDeviceState(userId, device, patch)
        setError(null)
        if (updated) {
          setDevices((prev) => prev.map((d) => (d.id === updated.id ? updated : d)))
        }
      } catch (e) {
        setError(formatErr(e, 'Failed to update device'))
        setTick((t) => t + 1)
      }
    },
    [userId],
  )

  const toggleDevicePower = useCallback(
    async (device: Device) => {
      await patchDevice(device, { power: !device.state.power })
    },
    [patchDevice],
  )

  const toggleAutomation = useCallback(async (automation: Automation) => {
    setAutomations((prev) =>
      prev.map((a) => (a.id === automation.id ? { ...a, enabled: !a.enabled } : a)),
    )
    try {
      await setAutomationEnabled(automation.id, !automation.enabled)
    } catch (e) {
      setError(formatErr(e, 'Failed to update automation'))
      setTick((t) => t + 1)
    }
  }, [])

  const value: HomeContextValue = {
    homes,
    activeHome,
    setActiveHomeId: (id) => setActiveHomeId(id),
    rooms,
    devices,
    automations,
    loading,
    error,
    toggleDevicePower,
    patchDevice,
    toggleAutomation,
    refreshDemo: () => setTick((t) => t + 1),
  }

  return <HomeContext.Provider value={value}>{children}</HomeContext.Provider>
}

export function useHomeContext() {
  const ctx = useContext(HomeContext)
  if (!ctx) throw new Error('useHomeContext must be used within HomeProvider')
  return ctx
}
