import { Icon } from "@iconify/react"
import { i18n } from "#imports"
import { SKIM_AI_LINKS } from "@/utils/constants/skim-ai"
import { openOptionsPage } from "@/utils/navigation"
import { version } from "../../../package.json"
import { AISmartContext } from "./components/ai-smart-context"
import { AlwaysTranslate } from "./components/always-translate"
import LanguageOptionsSelector from "./components/language-options-selector"
import { MoreMenu } from "./components/more-menu"
import Hotkey from "./components/node-translation-hotkey-selector"
import { ReleaseLink } from "./components/release-link"
import { SiteControlToggle } from "./components/site-control-toggle"
import TranslateButton from "./components/translate-button"
import TranslatePromptSelector from "./components/translate-prompt-selector"
import TranslateProviderField from "./components/translate-provider-field"
import { TranslationHubButton } from "./components/translation-hub-button"
import TranslationModeSelector from "./components/translation-mode-selector"

function App() {
  return (
    <>
      <div className="bg-background flex flex-col gap-4 px-6 pt-5 pb-4">
        <div className="flex items-center justify-between">
          <a href={SKIM_AI_LINKS.repo} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 font-semibold">
            <img src="/icon/32.png" alt="" className="size-6" />
            Skim AI
          </a>
          <div className="flex items-center">
            <TranslationHubButton />
            <a href={SKIM_AI_LINKS.issues} target="_blank" rel="noopener noreferrer" aria-label="反馈问题" title="反馈问题" className="rounded-md p-2 hover:bg-muted">
              <Icon icon="tabler:message-question" className="size-4" />
            </a>
            <ReleaseLink />
          </div>
        </div>
        <LanguageOptionsSelector />
        <TranslationModeSelector />
        <TranslateProviderField />
        <TranslatePromptSelector />
        <div className="w-full">
          <TranslateButton className="w-full" />
        </div>
        <SiteControlToggle />
        <AlwaysTranslate />
        <Hotkey />
        <AISmartContext />
      </div>
      <div className="flex items-center justify-between bg-neutral-200 px-2 py-1 dark:bg-neutral-800">
        <button
          type="button"
          className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 hover:bg-neutral-300 dark:hover:bg-neutral-700"
          onClick={() => {
            void openOptionsPage()
          }}
        >
          <Icon icon="tabler:settings" className="size-4" strokeWidth={1.6} />
          <span className="text-[13px] font-medium">
            {i18n.t("popup.options")}
          </span>
        </button>
        <span className="text-sm text-neutral-500 dark:text-neutral-400">
          {version}
        </span>
        <MoreMenu />
      </div>
    </>
  )
}

export default App
