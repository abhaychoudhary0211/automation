import { useState } from 'react'
import { Plus, RefreshCw } from 'lucide-react'
import { useHomeContext } from '@/context/HomeContext'
import { useAuthUser } from '@/hooks/useAuthUser'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { formatErrorMessage } from '@/lib/apiClient'
import { createRoom } from '@/services/rooms'

export function Rooms() {
  const { userId } = useAuthUser()
  const { activeHome, rooms, devices, loading, refreshDemo } = useHomeContext()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!activeHome || !name.trim()) return
    setBusy(true)
    setError(null)
    try {
      await createRoom(activeHome.id, name.trim(), rooms.length)
      setOpen(false)
      setName('')
      refreshDemo()
    } catch (err) {
      setError(formatErrorMessage(err, 'Failed to add room'))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-ink-500">Loading rooms…</p>
  }

  if (!activeHome) {
    return <p className="text-sm text-ink-500">Create a home from the Dashboard first.</p>
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-ink-900">Rooms</h1>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => refreshDemo()} aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button type="button" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> Add Room
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-ink-100 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-ink-100 bg-ink-50/80 text-xs uppercase tracking-wide text-ink-400">
            <tr>
              <th className="px-4 py-3 font-semibold">Room</th>
              <th className="px-4 py-3 font-semibold">Devices</th>
              <th className="px-4 py-3 font-semibold">Home</th>
            </tr>
          </thead>
          <tbody>
            {rooms.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-4 py-8 text-center text-ink-400">
                  No rooms yet. Add one to group devices.
                </td>
              </tr>
            ) : (
              rooms.map((room) => (
                <tr key={room.id} className="border-b border-ink-50 last:border-0">
                  <td className="px-4 py-3 font-semibold text-ink-900">{room.name}</td>
                  <td className="px-4 py-3 text-ink-600">
                    {devices.filter((d) => d.roomId === room.id).length}
                  </td>
                  <td className="px-4 py-3 text-ink-600">{activeHome.name}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={open} title="Add room" onClose={() => setOpen(false)}>
        <form className="space-y-4" onSubmit={handleCreate}>
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
              placeholder="Living Room"
            />
          </label>
          <Button type="submit" disabled={busy || !userId} className="w-full">
            {busy ? 'Saving…' : 'Create room'}
          </Button>
        </form>
      </Modal>
    </div>
  )
}
