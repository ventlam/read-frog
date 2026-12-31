import { PageLayout } from "../../components/page-layout"
import { SummaryModelField } from "../../components/summary-model-field"
import { ExamplePrompts } from "./example-prompts"
import { ExtractionToggles } from "./extraction-toggles"
import { YouTubeSummaryConfig } from "./youtube-summary-config"

export function YouTubeSummaryPage() {
  return (
    <PageLayout title="YouTube 视频摘要">
      <div className="space-y-6 py-6">
        <div>
          <p className="text-sm text-muted-foreground max-w-xl">
            提供商与开关会自动保存。修改后，在视频面板点击「重新生成」即可应用。
          </p>
        </div>
        <SummaryModelField feature="videoSummary" />
        <ExtractionToggles />
        <YouTubeSummaryConfig />
        <ExamplePrompts />
      </div>
    </PageLayout>
  )
}
