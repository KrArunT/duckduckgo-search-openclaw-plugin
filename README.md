# DuckDuckGo Search Plugin for OpenClaw

This workspace contains a local OpenClaw plugin that adds a
`duckduckgo_search` agent tool backed by DuckDuckGo Instant Answer plus
DuckDuckGo web/news search.

It does not replace OpenClaw's built-in `web_search` tool. Core OpenClaw only
supports `brave`, `gemini`, `grok`, `kimi`, and `perplexity` as
`tools.web.search.provider` values.

## What it provides

- Plugin id: `duckduckgo-search`
- Tool name: `duckduckgo_search`
- Result source marker: `duckduckgo-instant-answer`

The tool is best for:

- instant answers
- definitions
- topic abstracts
- web search results
- current news headlines

It is still not a full browser-grade search engine tool, but it is much more
useful for current-events queries than Instant Answer alone.

## Files

- `index.ts`: plugin entrypoint and tool implementation
- `openclaw.plugin.json`: plugin manifest and config schema
- `configure-openclaw-duckduckgo.sh`: helper that links the plugin and updates config

## Install and enable

Run:

```bash
./configure-openclaw-duckduckgo.sh
```

By default this:

- links the workspace into OpenClaw with `openclaw plugins install --link`
- adds `duckduckgo-search` to `plugins.allow`
- adds this workspace to `plugins.load.paths`
- enables `plugins.entries.duckduckgo-search`
- adds `duckduckgo_search` to global `tools.alsoAllow`
- restarts `openclaw-gateway.service` if available

## Plugin config

Optional plugin config goes under:

```json
{
  "plugins": {
    "entries": {
      "duckduckgo-search": {
        "enabled": true,
        "config": {
          "userAgent": "OpenClaw-DuckDuckGo-Search/0.1",
          "timeoutMs": 10000,
          "locale": "en-us"
        }
      }
    }
  }
}
```

## Tool API

Parameters:

- `query` required string
- `maxRelated` optional number, clamped to `1..10`
- `includeAbstract` optional boolean, default `true`
- `mode` optional: `auto`, `instant`, `web`, or `news`

`auto` is the default. It prefers `news` for time-sensitive queries such as
`latest`, `today`, or `breaking`, then falls back through instant answers and
web results.

## Validation and smoke test

List plugins:

```bash
openclaw plugins list
```

Validate config:

```bash
openclaw config validate
```

Example agent prompt:

```bash
openclaw agent --message 'Use duckduckgo_search to look up OpenClaw and summarize the result in one sentence.'
```

Example news prompt:

```bash
openclaw agent --message 'Use duckduckgo_search with mode news for: latest news on Iran war today. Summarize the top 3 links.'
```

If you use a tool profile like `coding`, plugin tools must be added with
`tools.alsoAllow` or `agents.list[].tools.alsoAllow`. Using `tools.allow`
replaces the profile selection rather than extending it.

## Limitations

- News/web results come from DuckDuckGo search endpoints and may be sparse or volatile.
- No strict domain filtering is implemented.
