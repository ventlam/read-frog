import type { SearchEngineConfig } from "./search-engines"

const MIN_SIDEBAR_WIDTH = 260
const MIN_RAIL_WIDTH = 320
const MAX_RAIL_WIDTH = 380
const RAIL_GAP = 36
const RIGHT_EDGE_PADDING = 20
const TOP_SCAN_HEIGHT = 540
const MAX_SCAN_NODES = 120
const MAX_SCAN_DEPTH = 4

export type MountMode = "sidebar" | "rail" | "inline" | "unmounted"

function isElementVisible(el: HTMLElement, win: Window): boolean {
  const style = win.getComputedStyle(el)
  return style.display !== "none" && style.visibility !== "hidden"
}

function measureContentRight(
  rcnt: HTMLElement,
  host: HTMLElement,
  centerCol: HTMLElement | null,
  rcntRect: DOMRect,
  win: Window,
): number {
  let maxRight = centerCol ? centerCol.getBoundingClientRect().right : rcntRect.left

  const queue: Array<{ el: HTMLElement, depth: number }> = []
  for (const child of Array.from(rcnt.children)) {
    if (child instanceof HTMLElement)
      queue.push({ el: child, depth: 1 })
  }

  let visited = 0
  while (queue.length > 0 && visited < MAX_SCAN_NODES) {
    const next = queue.shift()!
    const { el, depth } = next
    if (el === host || el.id === "rhs")
      continue
    if (el.tagName === "SCRIPT" || el.tagName === "STYLE" || el.tagName === "NOSCRIPT")
      continue

    visited++
    if (!isElementVisible(el, win))
      continue

    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0)
      continue
    if (rect.top > rcntRect.top + TOP_SCAN_HEIGHT || rect.bottom <= rcntRect.top)
      continue

    const isFullWidthWrapper = rect.width >= rcntRect.width - 160
    if (!isFullWidthWrapper && rect.width > 80 && rect.height > 32 && rect.right <= rcntRect.right + 4) {
      if (rect.right > maxRight)
        maxRight = rect.right
    }

    if (depth < MAX_SCAN_DEPTH && (isFullWidthWrapper || rect.right > maxRight)) {
      for (const child of Array.from(el.children)) {
        if (child instanceof HTMLElement)
          queue.push({ el: child, depth: depth + 1 })
      }
    }
  }

  return maxRight
}

function applyFlowStyles(host: HTMLElement, maxWidth?: string) {
  host.style.position = ""
  host.style.top = ""
  host.style.left = ""
  host.style.right = ""
  host.style.zIndex = ""
  host.style.width = "100%"
  host.style.maxWidth = maxWidth ?? "100%"
  host.style.marginBottom = "16px"
  host.style.boxSizing = "border-box"
}

export function mountSearchSummaryHost(
  host: HTMLElement,
  engineConfig: SearchEngineConfig,
  doc: Document = document,
  win: Window = window,
): { update: () => MountMode, cleanup: () => void } {
  let modifiedRcnt: { el: HTMLElement, prevPosition: string } | null = null

  const restoreRcntPosition = () => {
    if (modifiedRcnt) {
      modifiedRcnt.el.style.position = modifiedRcnt.prevPosition
      modifiedRcnt = null
    }
  }

  const update = (): MountMode => {
    const sidebar = doc.querySelector<HTMLElement>(engineConfig.sidebarAnchor)
    if (sidebar && isElementVisible(sidebar, win)) {
      const isGoogleRhs = engineConfig.sidebarAnchor === "#rhs"
      const sidebarWidth = sidebar.getBoundingClientRect().width
      if (!isGoogleRhs || sidebarWidth >= MIN_SIDEBAR_WIDTH) {
        restoreRcntPosition()
        applyFlowStyles(host, "400px")
        if (host.parentElement !== sidebar) {
          sidebar.insertAdjacentElement(engineConfig.sidebarPosition, host)
        }
        return "sidebar"
      }
    }

    const rcnt = doc.querySelector<HTMLElement>("#rcnt")
    if (rcnt) {
      const centerCol = doc.querySelector<HTMLElement>("#center_col")
      const rcntRect = rcnt.getBoundingClientRect()
      const contentRight = measureContentRight(rcnt, host, centerCol, rcntRect, win)
      const availableRight = rcntRect.right - (contentRight + RAIL_GAP) - RIGHT_EDGE_PADDING

      if (contentRight > rcntRect.left && availableRight >= MIN_RAIL_WIDTH) {
        const rcntStyle = win.getComputedStyle(rcnt)
        if (rcntStyle.position === "static") {
          if (!modifiedRcnt || modifiedRcnt.el !== rcnt) {
            restoreRcntPosition()
            modifiedRcnt = { el: rcnt, prevPosition: rcnt.style.position }
            rcnt.style.position = "relative"
          }
        }

        const borderLeft = Number.parseFloat(rcntStyle.borderLeftWidth || "0") || 0
        const paddingTop = Number.parseFloat(rcntStyle.paddingTop || "0") || 0
        const left = Math.max(0, Math.round(contentRight - rcntRect.left - borderLeft + RAIL_GAP))
        const top = Math.max(0, Math.round(paddingTop))
        const width = Math.min(MAX_RAIL_WIDTH, Math.floor(availableRight))

        host.style.position = "absolute"
        host.style.top = `${top}px`
        host.style.left = `${left}px`
        host.style.right = ""
        host.style.width = `${width}px`
        host.style.maxWidth = `${width}px`
        host.style.marginBottom = "0px"
        host.style.zIndex = "1"
        host.style.boxSizing = "border-box"

        if (host.parentElement !== rcnt) {
          rcnt.appendChild(host)
        }
        return "rail"
      }

      restoreRcntPosition()
      applyFlowStyles(host, "100%")
      const inlineTarget = centerCol ?? rcnt
      if (host.parentElement !== inlineTarget) {
        inlineTarget.insertAdjacentElement("afterbegin", host)
      }
      return "inline"
    }

    const resultsRoot = doc.querySelector<HTMLElement>(engineConfig.resultsSelector)
    if (resultsRoot?.parentElement) {
      restoreRcntPosition()
      applyFlowStyles(host, "100%")
      if (host.nextElementSibling !== resultsRoot) {
        resultsRoot.insertAdjacentElement("beforebegin", host)
      }
      return "inline"
    }

    return "unmounted"
  }

  update()

  let rafId = 0
  const scheduleUpdate = () => {
    if (rafId)
      return
    rafId = win.requestAnimationFrame(() => {
      rafId = 0
      update()
    })
  }

  win.addEventListener("resize", scheduleUpdate)

  let resizeObserver: ResizeObserver | null = null
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(scheduleUpdate)
    resizeObserver = observer
    const rcnt = doc.querySelector<HTMLElement>("#rcnt")
    const centerCol = doc.querySelector<HTMLElement>("#center_col")
    if (rcnt)
      observer.observe(rcnt)
    if (centerCol)
      observer.observe(centerCol)
  }

  let mutationObserver: MutationObserver | null = null
  const rcnt = doc.querySelector<HTMLElement>("#rcnt")
  if (rcnt) {
    mutationObserver = new MutationObserver((records) => {
      const relevant = records.some(record =>
        Array.from(record.addedNodes).some(node => node !== host)
        || Array.from(record.removedNodes).some(node => node !== host),
      )
      if (relevant)
        scheduleUpdate()
    })
    mutationObserver.observe(rcnt, { childList: true })
  }

  const cleanup = () => {
    if (rafId) {
      win.cancelAnimationFrame(rafId)
      rafId = 0
    }
    win.removeEventListener("resize", scheduleUpdate)
    resizeObserver?.disconnect()
    mutationObserver?.disconnect()
    restoreRcntPosition()
    host.remove()
  }

  return { update, cleanup }
}
