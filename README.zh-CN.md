# Skim AI

[English](README.md) · [在 Chrome 应用商店安装](https://chromewebstore.google.com/detail/peiomhlldhfamdimabodlicfaegkldmh) · [最近更新](https://github.com/ventlam/skimai/releases) · [反馈问题](https://github.com/ventlam/skimai/issues)

Skim AI 可以总结 YouTube 视频和搜索结果，翻译网页与字幕。安装后，在浏览器的扩展菜单中固定 Skim AI。点击图标，选择「更多 → 使用教程」可以重新打开新手指南。

## 模型配置

1. 打开「选项 → API 提供商」，选择或添加一家 AI 服务商。点击提供商名称进入官网，在开发者控制台的 API Keys 页面创建密钥。
2. 把密钥填入对应的 API Key 输入框，启用服务并选择模型。使用 OpenAI 兼容服务时，按服务商文档填写接口地址和模型 ID。
3. 在弹窗里选择翻译服务和目标语言。在「选项 → 通用」中为视频摘要和搜索摘要分别选择提供商。可指定不同的模型 ID，点击「保存模型」生效。留空使用提供商的默认模型。自动模式优先使用网页翻译所选的大模型，否则使用首个已启用的大模型。
4. 在「选项 → YouTube 视频摘要」里调整章节、时间戳跳转、精彩观点和输出语言。开关自动保存。输入提示词后点击「保存修改」，再到视频面板点击「重新生成」。

摘要和问答会将相关字幕、搜索结果片段或提问发给所选服务商，费用按该服务商的标准计算。请勿在反馈截图中展示密钥。网页翻译可以直接使用免费翻译服务。

## 看视频和查资料

- 打开提供字幕的 YouTube 视频，在播放器右侧查看概要。长视频会逐段展示进度和内容，点击章节时间戳即可跳到原片。还可以复制或下载字幕全文，在问答里追问细节。
- 在 Google、Bing 或 DuckDuckGo 搜索，查看摘要和引用来源。需要核对数字或原话时，点击引用回到原网页。
- 打开普通网页，点击扩展图标选择目标语言和翻译模式。需要双语字幕时，在「选项 → 视频字幕」里设置。

## 翻译提示词

在「选项 → 翻译」里编辑提示词。保留原文和目标语言占位符，按阅读场景补充要求。例如，阅读财报时可以加上这句。

> 保留公司名、股票代码、币种、增减方向和统计周期。区分同比与环比，每个百分比都与原文逐一对应。

阅读技术文档时，可以要求保留函数名、命令行参数和代码块。

## 译文样式

在「选项 → 翻译」中启用自定义样式，在 CSS 编辑器里保存以下示例。选择器沿用原有名称，方便继续使用以前保存的样式。

```css
[data-read-frog-custom-translation-style='custom'] {
  line-height: 1.7;
  padding-inline: 0.25em;
  border-inline-start: 2px solid #729948;
}
```

## 数据与开源

视频摘要缓存在本机。可选的笔记库同步使用 Read Frog 账号。详见[隐私政策](PRIVACY.md)和[开发与发布说明](DEVELOPMENT.md#发布-skim-ai)。

Skim AI 基于 [Read Frog](https://github.com/mengxi-ream/read-frog) 开发，感谢[上游贡献者](https://github.com/mengxi-ream/read-frog/graphs/contributors)提供翻译引擎与扩展框架。项目采用 [GPL-3.0 许可](LICENSE)。
