// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { createStore, Provider } from "jotai"
import { afterEach, describe, expect, it, vi } from "vitest"
import { configAtom } from "@/utils/atoms/config"
import { DEFAULT_CONFIG } from "@/utils/constants/config"
import { SummaryModelField } from "../summary-model-field"

vi.mock("@/utils/atoms/storage-adapter", () => ({
  storageAdapter: {
    get: vi.fn(async () => structuredClone(DEFAULT_CONFIG)),
    set: vi.fn(async () => {}),
    setMeta: vi.fn(async () => {}),
    watch: vi.fn(() => () => {}),
  },
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("summaryModelField searchSummary toggle", () => {
  it("renders search summary disabled by default and reveals model selector when enabled", async () => {
    const store = createStore()
    store.set(configAtom, structuredClone(DEFAULT_CONFIG))

    render(
      <Provider store={store}>
        <SummaryModelField feature="searchSummary" />
      </Provider>,
    )

    const toggle = screen.getByRole("switch", { name: "启用搜索摘要" })
    expect(toggle.getAttribute("aria-checked")).toBe("false")
    expect(screen.queryByLabelText("搜索摘要提供商")).toBeNull()

    fireEvent.click(toggle)

    await waitFor(() => {
      expect(toggle.getAttribute("aria-checked")).toBe("true")
      expect(screen.getByLabelText("搜索摘要提供商")).toBeTruthy()
    })
  })
})
