# Skim AI

[简体中文](README.zh-CN.md) · [Install from the Chrome Web Store](https://chromewebstore.google.com/detail/peiomhlldhfamdimabodlicfaegkldmh) · [Releases](https://github.com/ventlam/skimai/releases) · [Report an issue](https://github.com/ventlam/skimai/issues)

Skim AI summarizes YouTube videos and search results, translates webpages and subtitles, and lets you ask follow-up questions. The extension interface defaults to Simplified Chinese.

## Get started

1. Install Skim AI and pin it to your browser toolbar.
2. Open **Options → API providers** (选项 → API 提供商). Enable your provider, enter an API key from its developer console, and choose a model. Under **General** (通用), select a provider and optional model ID separately for video and search summaries. Auto mode uses the web translation model if it is an LLM or the first enabled LLM otherwise.
3. Open a YouTube video with captions. The panel shows key points, chapters and a transcript. Select a chapter timestamp to play that part of the video. You can read completed sections while a long summary is still in progress.

On Google, Bing or DuckDuckGo, check the cited results alongside the summary. To translate a webpage, choose the target language and translation service in the popup. Free translation services work without an AI key.

## Data and costs

Summaries and AI answers use your own provider account. The provider receives relevant captions, search result snippets or questions and may charge for usage. Video summaries are cached locally. The optional Notebase integration uses a Read Frog account. See the [privacy policy](PRIVACY.md) and [configuration guide in Chinese](README.zh-CN.md#模型配置).

## Development

Use Node.js 24 and the pnpm version in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm type-check
SKIP_FREE_API=true pnpm test
WXT_SKIP_ENV_VALIDATION=true pnpm build
```

Load `.output/chrome-mv3/` as an unpacked extension in Chrome. The test flag skips live translation services. See the [release guide](DEVELOPMENT.md#发布-skim-ai) for packaging and store updates.

## Credits and license

Skim AI is a fork of [Read Frog](https://github.com/mengxi-ream/read-frog). We thank its [contributors](https://github.com/mengxi-ream/read-frog/graphs/contributors) for the translation engine and extension framework. Skim AI is distributed under the [GNU GPL v3](LICENSE).
