const EXAMPLES = [
  { label: "访谈与观点", body: "区分主持人的提问和嘉宾的回答。先写核心判断，再列出支持这一判断的证据、适用条件和反例。" },
  { label: "财经与数据", body: "保留数字、币种、日期和比较基准。分开列出已经发生的事实、讲者的预测以及可能改变结论的风险。" },
  { label: "教程与操作", body: "按照实际操作顺序梳理步骤，每一步写清前提条件、操作方法和验证结果的办法。" },
]

export function ExamplePrompts() {
  const copyToClipboard = (text: string) => {
    void navigator.clipboard.writeText(text)
  }

  return (
    <div>
      <div className="flex items-baseline gap-3 mb-3">
        <h3 className="text-lg font-bold">提示词示例</h3>
        <span className="text-xs text-muted-foreground">复制后可按需修改和组合</span>
      </div>
      <div className="space-y-2.5">
        {EXAMPLES.map((p, i) => (
          <div
            key={i}
            className="rounded-xl border bg-card p-3 relative"
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] text-muted-foreground">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="text-sm font-semibold">{p.label}</span>
              </div>
              <button
                type="button"
                onClick={() => copyToClipboard(p.body)}
                className="text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted/50 transition-colors"
              >
                复制
              </button>
            </div>
            <pre className="font-mono text-xs text-muted-foreground leading-relaxed whitespace-pre-wrap max-h-28 overflow-hidden">
              {p.body}
            </pre>
          </div>
        ))}
      </div>
    </div>
  )
}
