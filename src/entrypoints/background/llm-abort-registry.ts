const abortGroups = new Map<string, Set<AbortController>>()

export interface ManagedAbortHandle {
  signal: AbortSignal
  cleanup: () => void
}

export function createManagedAbortHandle(groupId?: string, timeoutMs?: number): ManagedAbortHandle | undefined {
  if (!groupId && (timeoutMs === undefined || timeoutMs <= 0)) {
    return undefined
  }

  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined

  if (groupId) {
    let controllers = abortGroups.get(groupId)
    if (!controllers) {
      controllers = new Set()
      abortGroups.set(groupId, controllers)
    }
    controllers.add(controller)
  }

  if (timeoutMs !== undefined && timeoutMs > 0) {
    timer = setTimeout(() => {
      const timeoutErr = new Error(`Request timed out after ${timeoutMs}ms`)
      timeoutErr.name = "TimeoutError"
      controller.abort(timeoutErr)
    }, timeoutMs)
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      if (timer !== undefined) {
        clearTimeout(timer)
      }
      if (groupId) {
        const controllers = abortGroups.get(groupId)
        if (controllers) {
          controllers.delete(controller)
          if (controllers.size === 0) {
            abortGroups.delete(groupId)
          }
        }
      }
    },
  }
}

export function abortGroupRequests(groupId: string): void {
  const controllers = abortGroups.get(groupId)
  if (!controllers) {
    return
  }
  abortGroups.delete(groupId)
  const abortErr = new Error("Request cancelled")
  abortErr.name = "AbortError"
  for (const controller of controllers) {
    controller.abort(abortErr)
  }
}
