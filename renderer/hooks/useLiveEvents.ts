import { useEffect, useRef } from 'react'
import type { StageChangedEvent } from '../../electron/ipc/ipc-types'
import { isElectron } from './useIpc'

export function useStageChangedEvents(
  projectId: string | null,
  onStageChanged: (event: StageChangedEvent) => void
) {
  const cbRef = useRef(onStageChanged)
  cbRef.current = onStageChanged

  useEffect(() => {
    if (!isElectron || !projectId) return

    const unsub = window.potts.onStageChanged((event: StageChangedEvent) => {
      if (event.projectId === projectId) {
        cbRef.current(event)
      }
    })

    return unsub
  }, [projectId])
}
