import { Icon } from "@iconify/react"
import { i18n } from "#imports"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/base-ui/sidebar"
import { SKIM_AI_LINKS } from "@/utils/constants/skim-ai"

export function WhatsNewFooter() {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton render={<a href={SKIM_AI_LINKS.releases} target="_blank" rel="noopener noreferrer" />}>
          <Icon icon="tabler:history" />
          <span>{i18n.t("options.whatsNew.title")}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
