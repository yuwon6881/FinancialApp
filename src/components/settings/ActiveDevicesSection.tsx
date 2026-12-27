import { CalendarDays, Loader2, LogOut, MonitorSmartphone, Trash2 } from 'lucide-react'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { useEffect, useRef, useState } from 'react'
import * as api from '../../lib/api'
import type { SessionSummary } from '../../lib/api'
import { getErrorMessage } from '../../lib/errors'
import { buildMutationSuccessToast } from '../../lib/mutationToast'
import { useAppPrefs, useAppUi } from '../../contexts/AppContext'
import { AlertBanner } from '../ui/AlertBanner'
import { DisclosurePanel } from '../ui/DisclosurePanel'
import { MutationButtonContent, MutationStatusAnnouncement } from '../ui/MutationButtonContent'

const relativeTime = (iso: string | null): string => {
  if (!iso) return 'Never'
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`
}

export function ActiveDevicesSection({ revision = 0 }: {
  /** Rises when another card signs devices out, so the roster is read again. */
  revision?: number
}) {
  const { hideSensitive } = useAppPrefs()
  const { showToast } = useAppUi()
  const [open, setOpen] = useState(false)
  const [sessions, setSessions] = useState<SessionSummary[]>([])
  const [loading, setLoading] = useState(true)
  // A failed load is not an empty roster: say so and keep whatever list was last known.
  const [loadFailed, setLoadFailed] = useState(false)
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null)
  const [revokingOthers, setRevokingOthers] = useState(false)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])
  const load = async () => {
    setLoading(true)
    try {
      const next = await api.getSessions()
      if (!mountedRef.current) return
      setSessions(next)
      setLoadFailed(false)
    } catch {
      if (!mountedRef.current) return
      setLoadFailed(true)
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }
  useEffect(() => { void load() }, [revision])

  const revoke = async (id: string) => {
    if (hideSensitive || revokingSessionId !== null || revokingOthers) return
    const session = sessions.find(item => item.id === id)
    setRevokingSessionId(id)
    try {
      await api.revokeSession(id)
      await load()
      const copy = buildMutationSuccessToast({
        entity: 'Session',
        action: 'Revoked',
        recordName: session?.deviceName,
      })
      showToast(copy.message, copy.title, copy.tone)
    } catch (error) {
      showToast(getErrorMessage(error, 'Failed to revoke session.'), 'Error', 'error')
    } finally {
      setRevokingSessionId(null)
    }
  }
  const revokeOthers = async () => {
    if (hideSensitive || revokingSessionId !== null || revokingOthers) return
    setRevokingOthers(true)
    try {
      const { revokedCount } = await api.revokeAllSessions(true)
      await load()
      const copy = buildMutationSuccessToast({
        entity: 'Sessions',
        action: 'Revoked',
        message: `${revokedCount} other session${revokedCount === 1 ? '' : 's'} were revoked.`,
      })
      showToast(copy.message, copy.title, copy.tone)
    } catch (error) {
      showToast(getErrorMessage(error, 'Failed to log out other devices.'), 'Error', 'error')
    } finally {
      setRevokingOthers(false)
    }
  }

  const anyRevokeInProgress = revokingSessionId !== null || revokingOthers

  return (
    <DisclosurePanel
      open={open}
      onToggle={() => setOpen(value => !value)}
      icon={<MonitorSmartphone className="text-accent-ink" />}
      title="Active Devices"
      status={(
        <span className="inline-flex items-center gap-1 text-muted-foreground tabular-nums">
          {loading ? <><Loader2 className="size-3 animate-spin" /> Checking…</> : loadFailed ? 'Unavailable' : sessions.length}
        </span>
      )}
    >
      {loadFailed && !loading && (
        <AlertBanner variant="error" className="mb-2">
          <p>We could not load your devices. Check your connection and try again.</p>
          <div className="mt-2 flex justify-end">
            <Button variant="secondary" size="sm" type="button" onClick={() => void load()}>Try again</Button>
          </div>
        </AlertBanner>
      )}
      <div className="space-y-1.5">
        {sessions.map(session => {
          const isRevoking = revokingSessionId === session.id || (revokingOthers && !session.isCurrent)
          return (
            <div key={session.id} className="flex items-center justify-between gap-3 rounded-control inset-group px-4 py-3 text-caption" aria-busy={isRevoking}>
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="flex min-w-0 flex-wrap items-center gap-2 text-label text-foreground"><MonitorSmartphone className="size-3.5 shrink-0 text-accent-ink" />{session.deviceName || 'Unknown Device'}{session.isCurrent && <small className="shrink-0 text-accent-ink">Current</small>}</span>
                <span className="text-xs text-muted-foreground"><CalendarDays className="inline size-3" /> Logged in: {new Date(session.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })} · Last active: {relativeTime(session.lastActiveAt)}</span>
                {session.ipAddress && <span className="text-xs text-muted-foreground">IP: {session.ipAddress}</span>}
              </div>
              {!session.isCurrent && <IconButton type="button" onClick={() => void revoke(session.id)} disabled={hideSensitive || anyRevokeInProgress} aria-busy={revokingSessionId === session.id} label={`Revoke ${session.deviceName || 'device session'}`} className="size-11 shrink-0 text-muted-foreground hover:text-red-600 dark:hover:text-red-400 sm:size-8">{revokingSessionId === session.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Trash2 className="size-3.5" aria-hidden="true" />}<MutationStatusAnnouncement state={revokingSessionId === session.id ? 'deleting' : null} entityLabel={session.deviceName || 'device session'} /></IconButton>}
            </div>
          )
        })}
      </div>
      {sessions.length > 1 && <Button variant="tertiary" type="button" onClick={() => void revokeOthers()} disabled={hideSensitive || anyRevokeInProgress} aria-busy={revokingOthers} className="w-full gap-2 border-red-500/30 text-red-600 hover:bg-red-500/10 dark:text-red-400"><MutationButtonContent state={revokingOthers ? 'deleting' : null} entityLabel="other device sessions" idleLabel="Log out all other devices" busyLabel="Revoking…" idleIcon={<LogOut className="size-3.5" />} /></Button>}
    </DisclosurePanel>
  )
}
