import { useEffect, useRef } from 'react'
import type { TickEvent } from '../../electron/ipc/ipc-types'
import { isElectron } from './useIpc'

export function useLiveIssueRefresh(
  projectId: string | null,
  onRefresh: () => void
) {
  const onRefreshRef = useRef(onRefresh)
  onRefreshRef.current = onRefresh

  useEffect(() => {
    if (!isElectron || !projectId) return

    const unsub = window.potts.onTick((event: TickEvent) => {
      if (event.projectId === projectId) {
        onRefreshRef.current()
      }
    })

    return unsub
  }, [projectId])
}

export function useStageChangedEvents(
  projectId: string | null,
  onStageChanged: (event: TickEvent) => void
) {
  const cbRef = useRef(onStageChanged)
  cbRef.current = onStageChanged

  useEffect(() => {
    if (!isElectron || !projectId) return

    const unsub = window.potts.onStageChanged((event: TickEvent) => {
      if (event.projectId === projectId) {
        cbRef.current(event)
      }
    })

    return unsub
  }, [projectId])
}
