# vvoc agent tool contracts

Generated from the pure tool catalog. Do not edit by hand; run `bun run contracts:generate`.

- Package: `@osovv/vv-opencode@2.12.0`
- Tool contract revision: `1`
- Reference path: `templates/skills/vv-execute/references/tool-contracts.md`
- Current model-facing size: descriptions 8137 bytes, published input schemas 3914 bytes
- Baseline (commit f4319f8, SDK @opencode-ai/plugin@1.18.2, source-extraction): descriptions 8796 bytes, projected input schemas 6815 bytes

> Schema acceptance is structural only. It is not authorization, not proof of evidence,
> and not reviewer acceptance. A declared
> `writeScope` is an edit boundary, not a universal sandbox, and no tool here grants a
> state transition on its own.

## Reading guide

This is an on-demand reference; load only the tool section you need rather than the whole manual. Each tool section lists a closed field table, closed vocabularies, execute-time defaults, state/host prerequisites, conditional requirements, declared path kinds, result families, representative failures, and checked accept/reject examples. Tool sections: `hashline_edit`, `str_replace_editor`, `web_search`, `web_fetch`.

## Tools

### `hashline_edit`

- Summary: Apply exact hash-anchored line edits, range replacements, boundary inserts, delete, or rename.
- Description: Edit files using exact hash-anchored line references from the latest Read output.

| field | type | required | description |
| --- | --- | --- | --- |
| `filePath` | string | yes | Absolute path to the file to edit (non-empty; spaces inside the name are preserved) |
| `delete` | boolean | no | Delete the file instead of editing it |
| `rename` | string | no | Rename the file after edits are applied (non-empty when provided) |
| `edits` | array | yes | Hash-anchored edit operations to apply to the file |

Closed vocabularies:
- `edits[].op`: replace | replace_range | append | prepend

State/host prerequisites:
- absolute existing file path and current-file anchor validation
- model visibility for the routed edit tool

Conditional requirements:
- replace requires pos; replace_range requires pos and end
- append/prepend accept one anchor or none; null/[] deletes for replace/replace_range
- delete requires an empty edits list and forbids rename

Path kinds:
- `filePath` (absolute-file): absolute path; spaces inside the name are preserved
- `rename` (absolute-file): non-empty absolute destination path when provided

Result families:
- `hashline_edit:text-success`: model-visible success text returned to the host
- `hashline_edit:text-error`: model-visible Error text for a rejected edit
- `hashline_edit:success-metadata`: separately published bounded success metadata with filediff

Representative failures:
- `edits[0].typo`: unknown nested key names the edit index
- `edits[0].end`: conflicting insert anchors name the offending field

Checked examples:
- `hashline_edit:replace` (accept):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "replace",
        "pos": "2#VK#ZZ",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:replace-with-end` (accept):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "replace",
        "pos": "2#VK#ZZ",
        "end": "3#MB#ZZ",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:replace-range` (accept):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "replace_range",
        "pos": "2#VK#ZZ",
        "end": "3#MB#ZZ",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:delete-lines-null` (accept):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "replace_range",
        "pos": "2#VK#ZZ",
        "end": "3#MB#ZZ",
        "lines": null
      }
    ]
  }
  ```
- `hashline_edit:append-boundary` (accept):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "append",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:prepend-end-fallback` (accept):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "prepend",
        "end": "3#MB#ZZ",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:delete-file` (accept):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "delete": true,
    "edits": []
  }
  ```
- `hashline_edit:rename` (accept):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "rename": "/tmp/b.ts",
    "edits": [
      {
        "op": "append",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:reject-unknown-nested-key` (reject):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "append",
        "lines": [
          "x"
        ],
        "typo": 1
      }
    ]
  }
  ```
- `hashline_edit:reject-delete-rename` (reject):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "delete": true,
    "rename": "/tmp/b.ts",
    "edits": []
  }
  ```
- `hashline_edit:reject-replace-range-missing-end` (reject):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "replace_range",
        "pos": "2#VK#ZZ",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:reject-conflicting-insert-anchors` (reject):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "append",
        "pos": "2#VK#ZZ",
        "end": "3#MB#ZZ",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:reject-unsupported-op` (reject):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "set_line",
        "pos": "2#VK#ZZ",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:reject-replace-missing-pos` (reject):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "replace",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:reject-prepend-conflicting-anchors` (reject):
  ```json
  {
    "filePath": "/tmp/a.ts",
    "edits": [
      {
        "op": "prepend",
        "pos": "2#VK#ZZ",
        "end": "3#MB#ZZ",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```
- `hashline_edit:reject-delete-blank-path` (reject):
  ```json
  {
    "filePath": "",
    "delete": true,
    "edits": []
  }
  ```
- `hashline_edit:reject-rename-blank-path` (reject):
  ```json
  {
    "filePath": "",
    "rename": "/tmp/b.ts",
    "edits": [
      {
        "op": "append",
        "lines": [
          "x"
        ]
      }
    ]
  }
  ```

### `str_replace_editor`

- Summary: View, create, exactly replace, or insert into a file with the dsh command surface.
- Description: Custom editing tool for viewing, creating and editing files

| field | type | required | description |
| --- | --- | --- | --- |
| `command` | enum(view \| create \| str_replace \| insert) | yes | The command to run: view, create, str_replace, or insert |
| `path` | string | yes | Absolute path to file or directory |
| `file_text` | string | no | create only: content of the new file; an explicitly empty string is allowed |
| `old_str` | string | no | str_replace only: the exact, non-empty text to replace (whitespace is significant) |
| `new_str` | string | no | str_replace replacement text (omitted defaults to empty deletion; explicit empty is valid); required for insert |
| `insert_line` | integer | no | insert only: integer line index >= 0; new_str is inserted AFTER this line (the file-dependent upper bound is enforced by the editor) |
| `view_range` | array | no | view only: exact [start, end] line range. The length is fixed at 2; start >= 1 and end is -1 (end of file) or >= start are runtime-checked. |

Closed vocabularies:
- `command`: view | create | str_replace | insert

State/host prerequisites:
- path existence and directory checks in the editor
- current-file freshness for str_replace and insert

Conditional requirements:
- create requires file_text (explicit empty allowed)
- str_replace requires a non-empty old_str; omitted new_str deletes
- insert requires insert_line >= 0 and new_str; view_range length is exactly 2

Path kinds:
- `path` (absolute-file): absolute file or directory path; non-empty

Result families:
- `str_replace_editor:ok`: successful ok/output envelope
- `str_replace_editor:error`: error envelope

Representative failures:
- `path`: blank paths are rejected before any mutation
- `view_range`: a non-two-element range is diagnosed

Checked examples:
- `str_replace_editor:view` (accept):
  ```json
  {
    "command": "view",
    "path": "/tmp/a.ts",
    "view_range": [
      2,
      -1
    ]
  }
  ```
- `str_replace_editor:create` (accept):
  ```json
  {
    "command": "create",
    "path": "/tmp/a.ts",
    "file_text": ""
  }
  ```
- `str_replace_editor:str-replace-explicit-empty` (accept):
  ```json
  {
    "command": "str_replace",
    "path": "/tmp/a.ts",
    "old_str": "x",
    "new_str": ""
  }
  ```
- `str_replace_editor:str-replace-omitted-new-str` (accept):
  ```json
  {
    "command": "str_replace",
    "path": "/tmp/a.ts",
    "old_str": "x"
  }
  ```
- `str_replace_editor:insert` (accept):
  ```json
  {
    "command": "insert",
    "path": "/tmp/a.ts",
    "insert_line": 0,
    "new_str": ""
  }
  ```
- `str_replace_editor:reject-unknown-key` (reject):
  ```json
  {
    "command": "view",
    "path": "/tmp/a.ts",
    "nested": {
      "deep": 1
    }
  }
  ```
- `str_replace_editor:reject-unsupported-command` (reject):
  ```json
  {
    "command": "delete",
    "path": "/tmp/a.ts"
  }
  ```
- `str_replace_editor:reject-unconsumed-field` (reject):
  ```json
  {
    "command": "view",
    "path": "/tmp/a.ts",
    "old_str": "x"
  }
  ```
- `str_replace_editor:reject-create-missing-file-text` (reject):
  ```json
  {
    "command": "create",
    "path": "/tmp/a.ts"
  }
  ```
- `str_replace_editor:reject-empty-old-str` (reject):
  ```json
  {
    "command": "str_replace",
    "path": "/tmp/a.ts",
    "old_str": "",
    "new_str": "x"
  }
  ```
- `str_replace_editor:reject-insert-missing-line` (reject):
  ```json
  {
    "command": "insert",
    "path": "/tmp/a.ts",
    "new_str": "x"
  }
  ```
- `str_replace_editor:reject-view-range-shape` (reject):
  ```json
  {
    "command": "view",
    "path": "/tmp/a.ts",
    "view_range": [
      1
    ]
  }
  ```
- `str_replace_editor:reject-view-range-order` (reject):
  ```json
  {
    "command": "view",
    "path": "/tmp/a.ts",
    "view_range": [
      3,
      2
    ]
  }
  ```

### `web_search`

- Summary: Search the configured provider and return ranked Markdown results.
- Description: Search the web using the configured provider and return ranked results as Markdown. Use for discovering information; returns titles, URLs, snippets, and dates.

| field | type | required | description |
| --- | --- | --- | --- |
| `query` | string | yes | The search query; the text is sent unchanged. |
| `count` | integer | no | Number of results, integer 1 through 20, default 8. |
| `freshness` | enum(day \| week \| month \| year) | no | Optional time window restricting results: day, week, month, or year. |

Closed vocabularies:
- `freshness`: day | week | month | year

Execute-time defaults:
- `count` = `8` (re-applied at execute time)

State/host prerequisites:
- configured provider and permission prompt
- resolved credential (env or config) for non-native providers

Conditional requirements:
- count is an integer 1..20; freshness is optional

Result families:
- `web_search:exa`: ranked Markdown result from the Exa provider
- `web_search:brave`: ranked Markdown result from the Brave provider
- `web_search:zai`: ranked Markdown result from the regional Z.AI provider
- `web_search:deepseek`: ranked Markdown result from the DeepSeek provider

Representative failures:
- `count`: an out-of-range count is rejected before dispatch
- `credential`: unknown credential/provider fields are rejected

Checked examples:
- `web_search:default-count` (accept):
  ```json
  {
    "query": "vvoc"
  }
  ```
- `web_search:freshness-day` (accept):
  ```json
  {
    "query": "vvoc",
    "freshness": "day"
  }
  ```
- `web_search:freshness-week` (accept):
  ```json
  {
    "query": "vvoc",
    "freshness": "week"
  }
  ```
- `web_search:freshness-month` (accept):
  ```json
  {
    "query": "vvoc",
    "freshness": "month"
  }
  ```
- `web_search:freshness-year` (accept):
  ```json
  {
    "query": "vvoc",
    "freshness": "year"
  }
  ```
- `web_search:max-count` (accept):
  ```json
  {
    "query": "vvoc",
    "count": 20
  }
  ```
- `web_search:reject-unknown-key` (reject):
  ```json
  {
    "query": "vvoc",
    "extra": true
  }
  ```
- `web_search:reject-count-low` (reject):
  ```json
  {
    "query": "vvoc",
    "count": 0
  }
  ```
- `web_search:reject-count-high` (reject):
  ```json
  {
    "query": "vvoc",
    "count": 21
  }
  ```
- `web_search:reject-fractional-count` (reject):
  ```json
  {
    "query": "vvoc",
    "count": 1.5
  }
  ```
- `web_search:reject-string-count` (reject):
  ```json
  {
    "query": "vvoc",
    "count": "8"
  }
  ```
- `web_search:reject-unknown-freshness` (reject):
  ```json
  {
    "query": "vvoc",
    "freshness": "hour"
  }
  ```
- `web_search:reject-freshness-day-invalid-count` (reject):
  ```json
  {
    "query": "vvoc",
    "freshness": "day",
    "count": 0
  }
  ```
- `web_search:reject-freshness-week-invalid-count` (reject):
  ```json
  {
    "query": "vvoc",
    "freshness": "week",
    "count": 0
  }
  ```
- `web_search:reject-freshness-month-invalid-count` (reject):
  ```json
  {
    "query": "vvoc",
    "freshness": "month",
    "count": 0
  }
  ```
- `web_search:reject-freshness-year-invalid-count` (reject):
  ```json
  {
    "query": "vvoc",
    "freshness": "year",
    "count": 0
  }
  ```
- `web_search:reject-credential` (reject):
  ```json
  {
    "query": "vvoc",
    "credential": "secret",
    "provider": "brave"
  }
  ```

### `web_fetch`

- Summary: Fetch a known HTTP(S) URL and return Markdown, text, HTML, or a media attachment.
- Description: Fetch a known HTTP or HTTPS URL using the configured provider. Returns Markdown, text, raw HTML, or an image/PDF attachment.

| field | type | required | description |
| --- | --- | --- | --- |
| `url` | string | yes | The HTTP or HTTPS URL to retrieve; the URL is requested unchanged. |
| `format` | enum(markdown \| text \| html) | no | Output format for textual resources: markdown, text, or html. Default markdown. |
| `timeout` | number | no | Timeout in seconds: greater than 0 and at most 120; fractional values are allowed. Default 30. |

Closed vocabularies:
- `format`: markdown | text | html

Execute-time defaults:
- `format` = `"markdown"` (re-applied at execute time)
- `timeout` = `30` (re-applied at execute time; positive and at most 120)

State/host prerequisites:
- configured provider and permission prompt
- resolved credential for spider/zai providers

Conditional requirements:
- format defaults to markdown; timeout is positive and at most 120

Path kinds:
- `url` (url): absolute http(s) URL; the URL is requested unchanged and never echoed in diagnostics

Result families:
- `web_fetch:text-native`: native textual result envelope
- `web_fetch:text-spider`: Spider textual result envelope with request timing
- `web_fetch:text-zai`: regional Z.AI textual result envelope with reader metadata
- `web_fetch:text-deepseek`: DeepSeek textual result envelope with page metadata
- `web_fetch:media-native`: native media result envelope with a real attachment
- `web_fetch:media-spider`: Spider media result envelope with request timing
- `web_fetch:media-zai`: regional Z.AI media result envelope with a real attachment

Representative failures:
- `url`: a non-http(s) URL is rejected without echoing the raw URL
- `timeout`: an out-of-bounds timeout is rejected before dispatch

Checked examples:
- `web_fetch:default-format` (accept):
  ```json
  {
    "url": "https://example.test/page"
  }
  ```
- `web_fetch:format-text` (accept):
  ```json
  {
    "url": "https://example.test/page",
    "format": "text",
    "timeout": 0.5
  }
  ```
- `web_fetch:format-html` (accept):
  ```json
  {
    "url": "https://example.test/page",
    "format": "html",
    "timeout": 120
  }
  ```
- `web_fetch:reject-unknown-key` (reject):
  ```json
  {
    "url": "https://example.test/page",
    "extra": true
  }
  ```
- `web_fetch:reject-relative-url` (reject):
  ```json
  {
    "url": "/page"
  }
  ```
- `web_fetch:reject-file-scheme` (reject):
  ```json
  {
    "url": "file:///tmp/secret"
  }
  ```
- `web_fetch:reject-data-scheme` (reject):
  ```json
  {
    "url": "data:text/plain,hello"
  }
  ```
- `web_fetch:reject-unsupported-format` (reject):
  ```json
  {
    "url": "https://example.test/page",
    "format": "pdf"
  }
  ```
- `web_fetch:reject-markdown-invalid-timeout` (reject):
  ```json
  {
    "url": "https://example.test/page",
    "format": "markdown",
    "timeout": 0
  }
  ```
- `web_fetch:reject-text-invalid-timeout` (reject):
  ```json
  {
    "url": "https://example.test/page",
    "format": "text",
    "timeout": 0
  }
  ```
- `web_fetch:reject-html-invalid-timeout` (reject):
  ```json
  {
    "url": "https://example.test/page",
    "format": "html",
    "timeout": 0
  }
  ```
- `web_fetch:reject-zero-timeout` (reject):
  ```json
  {
    "url": "https://example.test/page",
    "timeout": 0
  }
  ```
- `web_fetch:reject-string-timeout` (reject):
  ```json
  {
    "url": "https://example.test/page",
    "timeout": "30"
  }
  ```
- `web_fetch:reject-credential` (reject):
  ```json
  {
    "url": "https://example.test/page",
    "apiKey": "secret",
    "provider": "spider"
  }
  ```
