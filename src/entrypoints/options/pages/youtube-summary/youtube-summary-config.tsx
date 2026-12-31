import { useAtom } from "jotai"
import { useState } from "react"
import { configFieldsAtomMap } from "@/utils/atoms/config"

const VARIABLES = ["{{Title}}", "{{Transcript}}", "{{Channel}}", "{{Duration}}"]

export function YouTubeSummaryConfig() {
  const [settings, setSettings] = useAtom(configFieldsAtomMap.videoSummary)
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const prompt = draft ?? settings.prompt
  const dirty = prompt !== settings.prompt

  const save = async () => {
    setSaving(true)
    setError(false)
    try {
      await setSettings({ prompt: prompt.trim() })
      setDraft(null)
    }
    catch {
      setError(true)
    }
    finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-xl border bg-card overflow-hidden">
      <div className="px-4 py-3 border-b flex items-center gap-3">
        <span className="text-sm font-semibold">YouTube 摘要提示词</span>
        <span className="text-xs text-muted-foreground">留空使用默认的详细概要和分点要点</span>
      </div>

      <div className="p-4 space-y-4">
        <div className="rounded-lg border bg-muted/20 overflow-hidden">
          <textarea
            aria-label="YouTube 摘要提示词"
            maxLength={8000}
            disabled={saving}
            placeholder="例如，重点区分讲者的判断与事实，保留所有关键数字和风险条件。"
            value={prompt}
            onChange={e => setDraft(e.target.value)}
            spellCheck={false}
            className="w-full h-56 border-none bg-transparent outline-none resize-y font-mono text-xs leading-relaxed p-3"
          />
          <div className="border-t bg-muted/30 px-3 py-2 flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
              可用变量：
            </span>
            {VARIABLES.map(v => (
              <button
                key={v}
                type="button"
                disabled={saving || prompt.length + v.length + 1 > 8000}
                onClick={() => setDraft(`${prompt} ${v}`)}
                className="font-mono text-[11px] font-medium text-emerald-800 bg-lime-100 border border-lime-300 rounded px-1.5 py-px cursor-pointer hover:bg-lime-200 transition-colors dark:bg-lime-900/40 dark:text-lime-300 dark:border-lime-700"
              >
                {v}
              </button>
            ))}
            <div className="flex-1" />
            <span className="font-mono text-[10px] text-muted-foreground">
              {prompt.length}
              {" "}
              / 8,000 字符
            </span>
          </div>
        </div>

        <p className="text-xs text-muted-foreground leading-relaxed">
          提示词用于指定摘要重点，标题和字幕会自动附上。长视频分段时，字幕变量对应本段内容，汇总时对应全片提纲。输出仍按面板结构展示。
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={() => void save()}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-4 py-2 text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            {saving ? "保存中…" : "保存修改"}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => setDraft("")}
            className="inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium hover:bg-muted/50 transition-colors"
          >
            恢复默认
          </button>
          <div className="flex-1" />
          {error && <span role="alert" className="text-xs text-destructive">保存失败，请重试</span>}
          {!saving && !error && <span role="status" className="text-xs text-muted-foreground">{dirty ? "尚未保存" : "已保存"}</span>}
        </div>
      </div>
    </div>
  )
}
