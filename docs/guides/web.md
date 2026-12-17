# Web search and retrieval

Ask the agent to search for sources or give it a URL to read. You can
change the search provider without changing your chat model.

| Tool | Default | Alternatives |
|---|---|---|
| `web_search` | Exa | Brave, Z.AI, DeepSeek |
| `web_fetch` | Direct HTTP requests | Spider, Z.AI, DeepSeek |

For example, to search with Brave but fetch pages directly, merge this
into `vvoc.json` and restart OpenCode:

```json
{
  "web": {
    "search": { "provider": "brave" },
    "fetch": { "provider": "native" }
  }
}
```

Set `BRAVE_API_KEY` in the OpenCode process environment. Other providers use
`EXA_API_KEY`, `SPIDER_API_KEY`, `ZAI_API_KEY` or `DEEPSEEK_API_KEY`.
Environment keys take precedence over configured keys. Never commit credentials.

Direct retrieval needs no API key and checks permission on each redirect.
External services receive the query or URL and may charge you. For `zai`,
choose `region` explicitly: `international` or `china`.
