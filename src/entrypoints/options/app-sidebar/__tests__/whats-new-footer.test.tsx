// @vitest-environment jsdom
import type { ReactNode } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ReleaseLink } from "@/entrypoints/popup/components/release-link"
import { SKIM_AI_LINKS } from "@/utils/constants/skim-ai"
import { getReviewUrl } from "@/utils/utils"
import WelcomePage from "../../pages/welcome"
import { ProductNav } from "../product-nav"
import { WhatsNewFooter } from "../whats-new-footer"

vi.mock("@iconify/react", () => ({ Icon: () => null }))
vi.mock("../../components/page-layout", () => ({ PageLayout: ({ children }: { children: ReactNode }) => <div>{children}</div> }))
vi.mock("@/components/ui/base-ui/sidebar", () => {
  const Box = ({ children }: { children: ReactNode }) => <div>{children}</div>
  return {
    SidebarGroup: Box, SidebarGroupContent: Box, SidebarGroupLabel: Box, SidebarMenu: Box, SidebarMenuItem: Box,
    SidebarMenuButton: ({ children, render }: { children: ReactNode, render: React.ReactElement<{ href?: string, to?: string }> }) => <a href={render.props.href ?? render.props.to}>{children}</a>,
  }
})

afterEach(cleanup)

describe("skim AI navigation", () => {
  it("links the popup and settings to Skim AI releases", () => {
    render(
      <>
        <WhatsNewFooter />
        <ReleaseLink />
      </>,
    )
    expect(screen.getAllByRole("link").map(el => el.getAttribute("href"))).toEqual(Array.from({ length: 2 }).fill("https://github.com/ventlam/skimai/releases"))
  })

  it("uses the in-extension guide in settings", () => {
    render(<MemoryRouter><ProductNav /></MemoryRouter>)
    expect(screen.getByText("popup.more.tutorial").closest("a")?.getAttribute("href")).toBe("/welcome")
    expect(screen.getByText("反馈问题").closest("a")?.href).toBe("https://github.com/ventlam/skimai/issues")
  })

  it("offers working settings routes directly from the guide", () => {
    render(<MemoryRouter><WelcomePage /></MemoryRouter>)
    expect(screen.getByText("配置模型").getAttribute("href")).toBe("/api-providers")
    expect(screen.getByText("翻译设置").getAttribute("href")).toBe("/translation")
    expect(screen.getByText("隐私政策").getAttribute("href")).toBe(SKIM_AI_LINKS.privacy)
    expect(getReviewUrl("popup")).toContain("/peiomhlldhfamdimabodlicfaegkldmh/reviews")
  })
})
