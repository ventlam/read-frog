export const searchSummaryStyles = /* css */ `
  :host {
    display: block;
    color-scheme: light;
    --bg: #FAF8F3;
    --bg-card: #FFFFFF;
    --bg-soft: #F4F1E8;
    --ink: #0F0F0E;
    --ink-soft: #2B2B27;
    --muted: #6E6E66;
    --muted-soft: #8F8F86;
    --line: #E5E1D5;
    --line-soft: #EFECE2;
    --line-strong: #D6D2C4;
    --brand: #0B3B30;
    --brand-hover: #0F4D40;
    --brand-ink: #FAF8F3;
    --accent: #D2F26C;
    --accent-soft: #EBF7BD;
    --accent-border: #DCE9B2;
    --accent-deep: #A4C73E;
    --cite-ink: #0B3B30;
    --cite-hover-bg: #D2F26C;
    --cite-hover-ink: #0B3B30;
    --chip: #F1EDE2;
    --shadow: 0 1px 3px rgba(15, 15, 15, 0.06), 0 8px 24px rgba(15, 15, 15, 0.06);
    --error: #C24A2D;
    --send-bg: #0F0F0E;
    --send-ink: #FAF8F3;
    --font-display: "Instrument Serif", "Times New Roman", Georgia, serif;
    --font-ui: "General Sans", -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
    --font-mono: "JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace;
    --r-sm: 6px;
    --r-md: 10px;
    --r-lg: 14px;
    --r-pill: 999px;
  }

  :host([data-theme="dark"]) {
    color-scheme: dark;
    --bg: #181A19;
    --bg-card: #202124;
    --bg-soft: #292B2F;
    --ink: #ECEEEB;
    --ink-soft: #C9CCC6;
    --muted: #9AA0A6;
    --muted-soft: #7E848A;
    --line: #35383C;
    --line-soft: #2C2F33;
    --line-strong: #484C52;
    --brand: #CBEB6B;
    --brand-hover: #DCF48F;
    --brand-ink: #111311;
    --accent: #D2F26C;
    --accent-soft: rgba(210, 242, 108, 0.14);
    --accent-border: rgba(210, 242, 108, 0.28);
    --accent-deep: #A4C73E;
    --cite-ink: #D2F26C;
    --cite-hover-bg: rgba(210, 242, 108, 0.28);
    --cite-hover-ink: #F4FAD9;
    --chip: #2E3136;
    --shadow: 0 2px 10px rgba(0, 0, 0, 0.34), 0 8px 28px rgba(0, 0, 0, 0.26);
    --error: #F28B82;
    --send-bg: #D2F26C;
    --send-ink: #111311;
  }

  *, *::before, *::after { box-sizing: border-box; }

  .skim-panel {
    width: 100%;
    font-family: var(--font-ui);
    color: var(--ink);
    background: var(--bg-card);
    border: 1px solid var(--line);
    border-radius: var(--r-lg);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    box-shadow: var(--shadow);
    -webkit-font-smoothing: antialiased;
    max-height: min(680px, calc(100vh - 140px));
    text-align: left;
  }

  .skim-header {
    padding: 12px 16px 10px;
    border-bottom: 1px solid var(--line);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }

  .skim-header-brand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .skim-wordmark {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-family: var(--font-display);
    font-style: italic;
    font-size: 19px;
    line-height: 1;
    letter-spacing: -0.02em;
    color: var(--brand);
  }

  .skim-context-chip {
    font-size: 10.5px;
    font-family: var(--font-mono);
    color: var(--muted);
    background: var(--bg-soft);
    border: 1px solid var(--line-soft);
    padding: 2px 7px;
    border-radius: 5px;
    letter-spacing: 0.03em;
    font-weight: 500;
    white-space: nowrap;
  }

  .skim-tabs {
    display: flex;
    gap: 4px;
    border-bottom: 1px solid var(--line);
    padding: 0 12px;
    background: var(--bg-card);
    flex-shrink: 0;
  }

  .skim-tab {
    font-family: var(--font-ui);
    font-size: 13px;
    font-weight: 500;
    color: var(--muted);
    padding: 10px 10px;
    border: none;
    background: transparent;
    cursor: pointer;
    position: relative;
    transition: color 0.14s ease;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .skim-tab:hover { color: var(--ink-soft); }
  .skim-tab.active {
    color: var(--ink);
    font-weight: 600;
  }
  .skim-tab.active::after {
    content: '';
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: -1px;
    height: 2px;
    background: var(--brand);
    border-radius: 2px 2px 0 0;
  }
  .skim-tab:focus-visible,
  .skim-btn:focus-visible,
  .skim-followup:focus-visible,
  .skim-composer-send:focus-visible,
  .skim-cite:focus-visible,
  a.skim-source:focus-visible {
    outline: 2px solid var(--accent-deep);
    outline-offset: 2px;
  }

  .skim-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--line-strong) transparent;
    padding: 14px 16px 14px;
    background: var(--bg-card);
  }
  .skim-body::-webkit-scrollbar { width: 6px; }
  .skim-body::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 3px; }
  .skim-body::-webkit-scrollbar-track { background: transparent; }

  .skim-label {
    font-family: var(--font-mono);
    font-size: 10.5px;
    font-weight: 600;
    color: var(--muted);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    margin-bottom: 8px;
  }

  .skim-summary-text {
    font-family: var(--font-ui);
    font-size: 13.5px;
    line-height: 1.65;
    letter-spacing: -0.005em;
    color: var(--ink);
    margin: 0 0 16px;
    text-wrap: pretty;
    word-break: break-word;
  }

  .skim-findings-section {
    padding-top: 12px;
    border-top: 1px solid var(--line-soft);
  }

  .skim-findings-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .skim-finding {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 9px 0;
    border-top: 1px solid var(--line-soft);
  }
  .skim-finding:first-child {
    border-top: none;
    padding-top: 2px;
  }
  .skim-finding:last-child {
    padding-bottom: 2px;
  }

  .skim-finding-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-deep);
    flex-shrink: 0;
    margin-top: 8px;
  }

  .skim-pick-desc {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    color: var(--ink-soft);
    line-height: 1.62;
    word-break: break-word;
  }

  .skim-cite-group {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    margin-left: 5px;
    vertical-align: baseline;
  }

  .skim-cite {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    font-family: var(--font-mono);
    font-size: 10.5px;
    font-weight: 600;
    line-height: 1;
    color: var(--cite-ink);
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
    border-radius: 4px;
    margin: 0 1px;
    cursor: pointer;
    text-decoration: none;
    transition: background 0.14s ease, color 0.14s ease;
    vertical-align: 1px;
  }
  .skim-cite.source-index {
    flex-shrink: 0;
    margin-top: 2px;
  }
  span.skim-cite { cursor: default; }
  a.skim-cite:hover {
    background: var(--cite-hover-bg);
    color: var(--cite-hover-ink);
  }

  .skim-source {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 6px;
    margin: 0 -6px;
    border-top: 1px solid var(--line-soft);
    border-radius: var(--r-sm);
    color: inherit;
    cursor: default;
    text-decoration: none;
    transition: background 0.12s ease;
  }
  a.skim-source { cursor: pointer; }
  a.skim-source:hover { background: var(--bg-soft); }
  a.skim-source:hover .skim-source-title { color: var(--brand); }
  .skim-source:first-of-type { border-top: none; }

  .skim-source-title {
    font-size: 13px;
    color: var(--ink);
    font-weight: 500;
    letter-spacing: -0.005em;
    line-height: 1.4;
    margin-bottom: 3px;
    word-break: break-word;
  }

  .skim-source-site {
    font-size: 11.5px;
    color: var(--muted);
    line-height: 1.45;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .skim-btn {
    font-family: var(--font-ui);
    font-weight: 500;
    font-size: 11.5px;
    line-height: 1;
    border-radius: var(--r-pill);
    border: 1px solid var(--line-strong);
    background: var(--bg-card);
    color: var(--ink-soft);
    padding: 5px 10px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
    white-space: nowrap;
  }
  .skim-btn:hover {
    background: var(--chip);
    color: var(--ink);
  }
  .skim-btn.ghost {
    border-color: transparent;
    background: transparent;
    color: var(--muted);
  }
  .skim-btn.ghost:hover {
    background: var(--chip);
    color: var(--ink);
  }

  .skim-ask-empty {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    margin-bottom: 8px;
  }

  .skim-followup {
    display: block;
    width: 100%;
    font-family: var(--font-ui);
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink);
    background: var(--bg-soft);
    border: 1px solid var(--line);
    border-radius: var(--r-md);
    padding: 9px 11px;
    cursor: pointer;
    text-align: left;
    margin-bottom: 7px;
    line-height: 1.4;
    transition: background 0.12s ease, border-color 0.12s ease;
  }
  .skim-followup:hover {
    background: var(--chip);
    border-color: var(--line-strong);
  }

  .skim-msg {
    font-size: 13px;
    line-height: 1.6;
    padding: 10px 12px;
    border-radius: var(--r-md);
    margin-bottom: 8px;
    word-break: break-word;
  }
  .skim-msg.user {
    background: var(--bg-soft);
    color: var(--ink);
    margin-left: 24px;
    border: 1px solid var(--line-soft);
  }
  .skim-msg.ai {
    background: transparent;
    color: var(--ink);
    margin-right: 16px;
    padding-left: 2px;
  }

  .skim-msg-label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10.5px;
    font-family: var(--font-mono);
    color: var(--muted);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    margin-bottom: 5px;
  }

  .skim-composer {
    padding: 8px 12px 10px;
    border-top: 1px solid var(--line);
    flex-shrink: 0;
  }

  .skim-composer-inner {
    display: flex;
    align-items: center;
    gap: 6px;
    background: var(--bg-soft);
    border: 1px solid var(--line);
    border-radius: var(--r-pill);
    padding: 4px 4px 4px 13px;
  }
  .skim-composer-inner:focus-within {
    border-color: var(--line-strong);
  }

  .skim-composer-input {
    flex: 1;
    border: none;
    background: transparent;
    outline: none;
    font-family: var(--font-ui);
    font-size: 12.5px;
    color: var(--ink);
    padding: 4px 0;
    min-width: 0;
  }
  .skim-composer-input::placeholder {
    color: var(--muted-soft);
  }

  .skim-composer-send {
    width: 26px;
    height: 26px;
    padding: 0;
    border-radius: 999px;
    background: var(--send-bg);
    color: var(--send-ink);
    border: 1px solid var(--send-bg);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: opacity 0.12s ease;
  }
  .skim-composer-send:disabled {
    background: var(--line);
    border-color: var(--line);
    color: var(--muted-soft);
    cursor: default;
  }

  .skim-foot {
    padding: 8px 14px;
    font-family: var(--font-ui);
    font-variant-numeric: tabular-nums;
    font-size: 11.5px;
    color: var(--muted);
    border-top: 1px solid var(--line-soft);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    background: var(--bg-soft);
    flex-shrink: 0;
  }

  .skim-foot-meta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .skim-foot-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .skim-loading {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--muted);
    font-size: 13px;
    padding: 20px 0;
  }

  .skim-spinner {
    width: 16px;
    height: 16px;
    border: 2px solid var(--line);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: skim-spin 0.6s linear infinite;
    flex-shrink: 0;
  }

  @keyframes skim-spin {
    to { transform: rotate(360deg); }
  }

  .skim-error {
    color: var(--error);
    font-size: 13px;
    line-height: 1.5;
    padding: 12px 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
  }

  .skim-empty {
    color: var(--muted);
    font-size: 13px;
    padding: 20px 0;
    text-align: center;
  }
`
