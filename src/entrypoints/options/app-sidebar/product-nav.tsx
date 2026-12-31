import { Icon } from "@iconify/react"
import { Link, useLocation } from "react-router"
import { i18n } from "#imports"
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/base-ui/sidebar"
import { SKIM_AI_LINKS } from "@/utils/constants/skim-ai"

export function ProductNav() {
  const { pathname } = useLocation()

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{i18n.t("options.sidebar.product")}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton render={<Link to="/welcome" />} isActive={pathname === "/welcome"}>
              <Icon icon="tabler:book" />
              <span>{i18n.t("popup.more.tutorial")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton render={<a href={SKIM_AI_LINKS.issues} target="_blank" rel="noopener noreferrer" />}>
              <Icon icon="tabler:message-question" />
              <span>反馈问题</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
