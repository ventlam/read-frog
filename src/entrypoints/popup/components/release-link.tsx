import { Icon } from "@iconify/react"
import { i18n } from "#imports"
import { SKIM_AI_LINKS } from "@/utils/constants/skim-ai"

export function ReleaseLink() {
  return (
    <a
      href={SKIM_AI_LINKS.releases}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={i18n.t("options.whatsNew.title")}
      title={i18n.t("options.whatsNew.title")}
      className="rounded-md p-2 hover:bg-muted"
    >
      <Icon icon="tabler:history" className="size-4" />
    </a>
  )
}
