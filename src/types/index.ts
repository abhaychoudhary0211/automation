export type DeviceType = 'light' | 'fan' | 'switch' | 'thermostat' | 'sensor' | 'other'

export type DeviceStatus = 'online' | 'offline' | 'unknown'

export interface DeviceState {
  power: boolean
  brightness?: number
  speed?: number
  temperature?: number
  humidity?: number
  [key: string]: boolean | number | string | undefined
}

export interface Home {
  id: string
  ownerId: string
  name: string
  timezone: string
  locationLabel?: string
  createdAt: number
  updatedAt: number
}

export interface Room {
  id: string
  homeId: string
  name: string
  icon?: string
  order: number
  createdAt: number
  updatedAt: number
}

export interface Device {
  id: string
  homeId: string
  roomId: string
  name: string
  type: DeviceType
  status: DeviceStatus
  state: DeviceState
  /** Topic path only — never includes broker secrets */
  mqttTopic?: string
  lastSeenAt?: number
  createdAt: number
  updatedAt: number
}

export type AutomationTriggerType = 'time' | 'device' | 'manual'
export type AutomationActionType = 'set_power' | 'set_brightness' | 'set_speed'

export interface AutomationTrigger {
  type: AutomationTriggerType
  at?: string
  deviceId?: string
  whenPower?: boolean
}

export interface AutomationAction {
  type: AutomationActionType
  deviceId: string
  power?: boolean
  brightness?: number
  speed?: number
}

export interface Automation {
  id: string
  homeId: string
  name: string
  enabled: boolean
  trigger: AutomationTrigger
  actions: AutomationAction[]
  createdAt: number
  updatedAt: number
}

export interface DeviceCommand {
  id: string
  homeId: string
  deviceId: string
  ownerId: string
  payload: Partial<DeviceState>
  status: 'pending' | 'sent' | 'acked' | 'failed'
  createdAt: number
  processedAt?: number
}

export type ActivityType =
  | 'home_created'
  | 'room_created'
  | 'device_created'
  | 'device_updated'
  | 'automation_updated'

export interface ActivityLog {
  id: string
  homeId: string
  ownerId: string
  type: ActivityType
  message: string
  meta?: Record<string, unknown> | null
  createdAt: number
}
