import { IconArrowUpRight, IconBrandYoutube, IconLanguage, IconSearch } from "@tabler/icons-react"
import { Link } from "react-router"
import { SKIM_AI_LINKS } from "@/utils/constants/skim-ai"
import { PageLayout } from "../components/page-layout"

const destinations = [
  { title: "看视频", description: "打开有字幕的 YouTube 视频，在播放器右侧看概要。点章节时间戳，可回到原片核对细节。", action: "打开 YouTube", href: "https://www.youtube.com/", icon: IconBrandYoutube },
  { title: "查资料", description: "在 Google 输入一个问题，读完搜索摘要，再打开感兴趣的来源查看原文。", action: "打开 Google", href: "https://www.google.com/", icon: IconSearch },
  { title: "翻译网页", description: "打开普通网页，点击工具栏上的 Skim AI，选择目标语言和翻译服务。使用免费翻译服务可跳过模型配置。", action: "翻译设置", href: "/translation", icon: IconLanguage },
]

export default function WelcomePage() {
  return (
    <PageLayout title="使用教程" innerClassName="py-8">
      <section className="rounded-2xl border border-lime-200 bg-lime-50 p-6 dark:border-lime-900 dark:bg-lime-950/30">
        <div className="flex items-center gap-2 font-medium">
          <img src="/icon/32.png" alt="" className="size-6" />
          Skim AI
        </div>
        <h2 className="mt-5 text-2xl font-semibold tracking-tight">先选一个模型，试试视频和搜索摘要</h2>
        <p className="mt-2 max-w-xl text-sm leading-6">
          在「API 提供商」中启用一家 AI 服务，填写自己的 API 密钥并选择模型。生成摘要时，字幕或搜索结果会发给所选服务商，费用按服务商的标准计算。
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-5 text-sm font-medium">
          <Link to="/api-providers" className="rounded-lg bg-emerald-900 px-4 py-2 text-white hover:bg-emerald-800">配置模型</Link>
          <a href={SKIM_AI_LINKS.providerGuide} target="_blank" rel="noopener noreferrer" className="hover:underline">如何获取密钥</a>
        </div>
      </section>
      <div className="mt-6 divide-y">
        {destinations.map(({ title, description, action, href, icon: Icon }) => (
          <section key={title} className="flex items-start gap-4 py-5">
            <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <div className="flex flex-1 flex-col gap-3 @xl:flex-row @xl:items-center @xl:justify-between">
              <div>
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-1 max-w-lg text-sm leading-6 text-muted-foreground">{description}</p>
              </div>
              {href.startsWith("/")
                ? <Link to={href} className="shrink-0 text-sm text-link hover:underline">{action}</Link>
                : (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-sm text-link hover:underline">
                      {action}
                      <IconArrowUpRight aria-hidden="true" className="size-4" />
                    </a>
                  )}
            </div>
          </section>
        ))}
      </div>
      <footer className="mt-4 flex flex-wrap justify-between gap-3 text-xs text-muted-foreground">
        <span>在浏览器的扩展菜单中固定 Skim AI，随时切换目标语言。</span>
        <a href={SKIM_AI_LINKS.privacy} target="_blank" rel="noopener noreferrer" className="hover:underline">隐私政策</a>
      </footer>
    </PageLayout>
  )
}
