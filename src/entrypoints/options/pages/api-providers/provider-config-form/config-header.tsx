import type { APIProviderTypes } from "@/types/config/provider"
import { i18n } from "#imports"
import ProviderIcon from "@/components/provider-icon"
import { useTheme } from "@/components/providers/theme-provider"
import { PROVIDER_ITEMS } from "@/utils/constants/providers"
import { SKIM_AI_LINKS } from "@/utils/constants/skim-ai"

export function ConfigHeader({ providerType }: { providerType: APIProviderTypes }) {
  const { theme } = useTheme()

  return (
    <div className="flex items-start justify-between">
      <a href={PROVIDER_ITEMS[providerType].website} className="flex items-center gap-2" target="_blank" rel="noreferrer">
        <ProviderIcon
          logo={PROVIDER_ITEMS[providerType].logo(theme)}
          name={PROVIDER_ITEMS[providerType].name}
          size="base"
          className="group hover:cursor-pointer"
          textClassName="font-medium group-hover:text-link"
        />
      </a>
      <a href={SKIM_AI_LINKS.providerGuide} className="text-xs text-link hover:opacity-90" target="_blank" rel="noreferrer">
        {i18n.t("options.apiProviders.howToConfigure")}
      </a>
    </div>
  )
}
