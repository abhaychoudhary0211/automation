import type { Automation, Device, Home, Room } from '@/types'

const PREFIX = 'nexus-demo:'

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function write<T>(key: string, value: T) {
  localStorage.setItem(PREFIX + key, JSON.stringify(value))
}

function now() {
  return Date.now()
}

function id(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`
}

export function seedDemoIfEmpty(ownerId: string) {
  const homes = read<Home[]>('homes', [])
  if (homes.some((h) => h.ownerId === ownerId)) return

  const homeId = id('home')
  const livingId = id('room')
  const bedroomId = id('room')
  const kitchenId = id('room')
  const t = now()

  const home: Home = {
    id: homeId,
    ownerId,
    name: 'Sunset Villa',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    locationLabel: 'San Francisco, CA',
    createdAt: t,
    updatedAt: t,
  }

  const rooms: Room[] = [
    { id: livingId, homeId, name: 'Living Room', order: 0, createdAt: t, updatedAt: t },
    { id: bedroomId, homeId, name: 'Bedroom', order: 1, createdAt: t, updatedAt: t },
    { id: kitchenId, homeId, name: 'Kitchen', order: 2, createdAt: t, updatedAt: t },
  ]

  const devices: Device[] = [
    {
      id: id('dev'),
      homeId,
      roomId: livingId,
      name: 'Ceiling Lights',
      type: 'light',
      status: 'online',
      state: { power: true, brightness: 78 },
      mqttTopic: `homes/${homeId}/devices/living-lights`,
      lastSeenAt: t,
      createdAt: t,
      updatedAt: t,
    },
    {
      id: id('dev'),
      homeId,
      roomId: livingId,
      name: 'Floor Lamp',
      type: 'light',
      status: 'online',
      state: { power: false, brightness: 40 },
      mqttTopic: `homes/${homeId}/devices/floor-lamp`,
      lastSeenAt: t,
      createdAt: t,
      updatedAt: t,
    },
    {
      id: id('dev'),
      homeId,
      roomId: livingId,
      name: 'Ceiling Fan',
      type: 'fan',
      status: 'online',
      state: { power: true, speed: 2 },
      mqttTopic: `homes/${homeId}/devices/living-fan`,
      lastSeenAt: t,
      createdAt: t,
      updatedAt: t,
    },
    {
      id: id('dev'),
      homeId,
      roomId: bedroomId,
      name: 'Bedside Light',
      type: 'light',
      status: 'online',
      state: { power: false, brightness: 30 },
      mqttTopic: `homes/${homeId}/devices/bedside`,
      lastSeenAt: t,
      createdAt: t,
      updatedAt: t,
    },
    {
      id: id('dev'),
      homeId,
      roomId: bedroomId,
      name: 'AC Thermostat',
      type: 'thermostat',
      status: 'online',
      state: { power: true, temperature: 22 },
      mqttTopic: `homes/${homeId}/devices/bedroom-ac`,
      lastSeenAt: t,
      createdAt: t,
      updatedAt: t,
    },
    {
      id: id('dev'),
      homeId,
      roomId: kitchenId,
      name: 'Exhaust Fan',
      type: 'fan',
      status: 'offline',
      state: { power: false, speed: 1 },
      mqttTopic: `homes/${homeId}/devices/exhaust`,
      lastSeenAt: t - 3600_000,
      createdAt: t,
      updatedAt: t,
    },
    {
      id: id('dev'),
      homeId,
      roomId: kitchenId,
      name: 'Coffee Maker',
      type: 'switch',
      status: 'online',
      state: { power: false },
      mqttTopic: `homes/${homeId}/devices/coffee`,
      lastSeenAt: t,
      createdAt: t,
      updatedAt: t,
    },
  ]

  const automations: Automation[] = [
    {
      id: id('auto'),
      homeId,
      name: 'Good Morning',
      enabled: true,
      trigger: { type: 'time', at: '07:00' },
      actions: [
        { type: 'set_power', deviceId: devices[0].id, power: true },
        { type: 'set_brightness', deviceId: devices[0].id, brightness: 90 },
      ],
      createdAt: t,
      updatedAt: t,
    },
    {
      id: id('auto'),
      homeId,
      name: 'Away Mode',
      enabled: false,
      trigger: { type: 'manual' },
      actions: devices.map((d) => ({
        type: 'set_power' as const,
        deviceId: d.id,
        power: false,
      })),
      createdAt: t,
      updatedAt: t,
    },
  ]

  write('homes', [...homes, home])
  write('rooms', [...read<Room[]>('rooms', []), ...rooms])
  write('devices', [...read<Device[]>('devices', []), ...devices])
  write('automations', [...read<Automation[]>('automations', []), ...automations])
}

export const demoStore = {
  listHomes(ownerId: string) {
    return read<Home[]>('homes', []).filter((h) => h.ownerId === ownerId)
  },
  createHome(ownerId: string, data: Pick<Home, 'name' | 'timezone' | 'locationLabel'>) {
    const home: Home = {
      id: id('home'),
      ownerId,
      ...data,
      createdAt: now(),
      updatedAt: now(),
    }
    write('homes', [...read<Home[]>('homes', []), home])
    return home
  },
  listRooms(homeId: string) {
    return read<Room[]>('rooms', [])
      .filter((r) => r.homeId === homeId)
      .sort((a, b) => a.order - b.order)
  },
  createRoom(homeId: string, name: string) {
    const rooms = read<Room[]>('rooms', [])
    const room: Room = {
      id: id('room'),
      homeId,
      name,
      order: rooms.filter((r) => r.homeId === homeId).length,
      createdAt: now(),
      updatedAt: now(),
    }
    write('rooms', [...rooms, room])
    return room
  },
  listDevices(homeId: string) {
    return read<Device[]>('devices', []).filter((d) => d.homeId === homeId)
  },
  createDevice(
    homeId: string,
    data: Pick<Device, 'roomId' | 'name' | 'type'> & { mqttTopic?: string },
  ) {
    const device: Device = {
      id: id('dev'),
      homeId,
      roomId: data.roomId,
      name: data.name,
      type: data.type,
      status: 'online',
      state: { power: false, brightness: 80, speed: 1, temperature: 22 },
      mqttTopic: data.mqttTopic ?? `homes/${homeId}/devices/${id('topic')}`,
      lastSeenAt: now(),
      createdAt: now(),
      updatedAt: now(),
    }
    write('devices', [...read<Device[]>('devices', []), device])
    return device
  },
  updateDeviceState(deviceId: string, patch: Partial<Device['state']>) {
    const devices = read<Device[]>('devices', [])
    const next = devices.map((d) =>
      d.id === deviceId
        ? { ...d, state: { ...d.state, ...patch }, updatedAt: now(), lastSeenAt: now() }
        : d,
    )
    write('devices', next)
    return next.find((d) => d.id === deviceId) ?? null
  },
  listAutomations(homeId: string) {
    return read<Automation[]>('automations', []).filter((a) => a.homeId === homeId)
  },
  setAutomationEnabled(automationId: string, enabled: boolean) {
    const autos = read<Automation[]>('automations', [])
    const next = autos.map((a) =>
      a.id === automationId ? { ...a, enabled, updatedAt: now() } : a,
    )
    write('automations', next)
    return next.find((a) => a.id === automationId) ?? null
  },
  createAutomation(
    homeId: string,
    data: Pick<Automation, 'name' | 'trigger' | 'actions' | 'enabled'>,
  ) {
    const automation: Automation = {
      id: id('auto'),
      homeId,
      ...data,
      createdAt: now(),
      updatedAt: now(),
    }
    write('automations', [...read<Automation[]>('automations', []), automation])
    return automation
  },
}
