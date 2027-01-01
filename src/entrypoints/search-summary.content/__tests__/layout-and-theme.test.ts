// @vitest-environment jsdom
import type { SearchEngineConfig } from "../search-engines"
import { afterEach, describe, expect, it } from "vitest"
import { mountSearchSummaryHost } from "../layout"
import { detectHostTheme, observeHostTheme, parseRgbColor } from "../theme"

const GOOGLE_ENGINE: SearchEngineConfig = {
  name: "Google",
  queryParam: "q",
  resultsSelector: "#search",
  sidebarAnchor: "#rhs",
  sidebarPosition: "afterbegin",
  resultItemSelector: "div.g",
  resultTitleSelector: "h3",
  resultSnippetSelector: "[data-sncf], .VwiC3b",
}

const BING_ENGINE: SearchEngineConfig = {
  name: "Bing",
  queryParam: "q",
  resultsSelector: "#b_results",
  sidebarAnchor: "#b_context",
  sidebarPosition: "afterbegin",
  resultItemSelector: "li.b_algo",
  resultTitleSelector: "h2",
  resultSnippetSelector: ".b_caption p",
}

function mockRect(el: HTMLElement, rect: { left: number, top: number, width: number, height: number }) {
  el.getBoundingClientRect = () => ({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({}),
  })
}

afterEach(() => {
  document.body.innerHTML = ""
  document.body.style.backgroundColor = ""
  document.documentElement.style.backgroundColor = ""
  document.documentElement.className = ""
  document.documentElement.removeAttribute("data-theme")
})

describe("search summary theme detection", () => {
  it("parses rgb, rgba and CSS4 rgb color strings", () => {
    expect(parseRgbColor("rgb(31, 31, 31)")).toEqual({ r: 31, g: 31, b: 31, a: 1 })
    expect(parseRgbColor("rgba(255, 255, 255, 0.5)")).toEqual({ r: 255, g: 255, b: 255, a: 0.5 })
    expect(parseRgbColor("rgb(32 33 36 / 1)")).toEqual({ r: 32, g: 33, b: 36, a: 1 })
    expect(parseRgbColor("transparent")).toBeNull()
  })

  it("detects Google dark mode and light mode from computed page background", () => {
    document.body.style.backgroundColor = "rgb(31, 31, 31)"
    expect(detectHostTheme()).toBe("dark")

    document.body.style.backgroundColor = "rgb(255, 255, 255)"
    expect(detectHostTheme()).toBe("light")
  })

  it("syncs data-theme on host when body style changes", async () => {
    document.body.style.backgroundColor = "rgb(31, 31, 31)"
    const host = document.createElement("div")
    const stop = observeHostTheme(host)
    expect(host.dataset.theme).toBe("dark")

    document.body.style.backgroundColor = "rgb(255, 255, 255)"
    await Promise.resolve()
    expect(host.dataset.theme).toBe("light")
    stop()
  })
})

describe("search summary layout mounting", () => {
  it("places panel next to Google AI Overview instead of pinning to far right edge on wide screens", () => {
    const rcnt = document.createElement("div")
    rcnt.id = "rcnt"
    const aiOverview = document.createElement("div")
    const aiSources = document.createElement("div")
    aiOverview.appendChild(aiSources)
    const centerCol = document.createElement("div")
    centerCol.id = "center_col"
    rcnt.append(aiOverview, centerCol)
    document.body.appendChild(rcnt)

    // Wide 2400px viewport: center_col ends at 832, AI Overview sources end at 1180
    mockRect(rcnt, { left: 0, top: 120, width: 2400, height: 1400 })
    mockRect(aiOverview, { left: 0, top: 120, width: 2400, height: 320 })
    mockRect(aiSources, { left: 860, top: 130, width: 320, height: 260 })
    mockRect(centerCol, { left: 180, top: 460, width: 652, height: 900 })

    const host = document.createElement("div")
    const layout = mountSearchSummaryHost(host, GOOGLE_ENGINE)

    expect(layout.update()).toBe("rail")
    expect(host.parentElement).toBe(rcnt)
    expect(host.style.position).toBe("absolute")
    // Placed right after AI Overview (1180 + 36 = 1216), NOT stranded at right: 0
    expect(host.style.left).toBe("1216px")
    expect(host.style.right).toBe("")
    expect(host.style.width).toBe("380px")

    layout.cleanup()
  })

  it("falls back to inline flow when narrow viewport lacks room beside AI Overview", () => {
    const rcnt = document.createElement("div")
    rcnt.id = "rcnt"
    const aiSources = document.createElement("div")
    const centerCol = document.createElement("div")
    centerCol.id = "center_col"
    rcnt.append(aiSources, centerCol)
    document.body.appendChild(rcnt)

    // 1280px viewport where AI Overview reaches 1120px -> only 104px left on the right
    mockRect(rcnt, { left: 0, top: 120, width: 1280, height: 1200 })
    mockRect(aiSources, { left: 820, top: 130, width: 300, height: 260 })
    mockRect(centerCol, { left: 160, top: 420, width: 652, height: 800 })

    const host = document.createElement("div")
    const layout = mountSearchSummaryHost(host, GOOGLE_ENGINE)

    expect(layout.update()).toBe("inline")
    expect(host.parentElement).toBe(centerCol)
    expect(host.style.position).toBe("")
    expect(host.style.width).toBe("100%")

    layout.cleanup()
  })

  it("mounts into native visible #rhs sidebar when Google provides one", () => {
    const rcnt = document.createElement("div")
    rcnt.id = "rcnt"
    const rhs = document.createElement("div")
    rhs.id = "rhs"
    rcnt.appendChild(rhs)
    document.body.appendChild(rcnt)

    mockRect(rhs, { left: 900, top: 120, width: 370, height: 600 })

    const host = document.createElement("div")
    const layout = mountSearchSummaryHost(host, GOOGLE_ENGINE)

    expect(layout.update()).toBe("sidebar")
    expect(host.parentElement).toBe(rhs)
    expect(host.style.width).toBe("100%")

    layout.cleanup()
  })

  it("mounts into engine-specific sidebar on Bing", () => {
    const context = document.createElement("aside")
    context.id = "b_context"
    document.body.appendChild(context)

    const host = document.createElement("div")
    const layout = mountSearchSummaryHost(host, BING_ENGINE)

    expect(layout.update()).toBe("sidebar")
    expect(host.parentElement).toBe(context)

    layout.cleanup()
  })
})
