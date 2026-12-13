# Read-only OpenCode usage checks

Use the CLI first. These checks target the OpenCode 2.5.1 local schema, not a remote server or legacy V1 tables. If the file or columns are missing, report that limitation. Do not initialize, migrate, repair or copy the database. Do not query message bodies, tools or full metadata.

Use a file URI with `mode=ro`, for example `sqlite3 -readonly "$db"` or Python `sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)`. Set `PRAGMA query_only=ON` and bind `:session` to the requested session ID. Use the same database as the CLI: `VVOC_ANALYTICS_DATA_HOME` selects an isolated data root containing `opencode/opencode.db`; otherwise check `OPENCODE_DB`, `OPENCODE_DATA_HOME/opencode.db`, then the XDG data root's `opencode/opencode.db`. Resolve relative `OPENCODE_DB` names under the OpenCode data directory.

## Session counters

```sql
SELECT version, tokens_input, tokens_cache_read, tokens_cache_write,
       tokens_output, tokens_reasoning, cost
FROM session_v2 WHERE id = :session;
```

These are cumulative session counters. `version` belongs to the session. Don't multiply cumulative snapshots by the number of messages.

## Message coverage

```sql
SELECT m.type, count(*) AS messages,
       count(json_extract(m.data,'$.tokens.input')) AS with_input,
       count(json_extract(m.data,'$.cost')) AS with_cost,
       count(json_extract(m.data,'$.agent')) AS with_agent
FROM session_message m JOIN session_v2 s ON s.id = m.session_id
WHERE m.session_id = :session AND m.type IN ('assistant','compaction')
  AND json_valid(m.data)
  AND (s.fork_session_id IS NULL OR m.time_created >= s.time_created)
GROUP BY m.type;
```

The fork condition excludes copied history. Availability of one field doesn't imply complete token counters. Use `vvoc analytics cache-hit-rate` for the rate across all steps with valid counters. It groups by UTC creation date and excludes rows without complete usage. Compactions may lack an agent. The `vvoc` dimension uses the nearest preceding user message's `metadata.vvocVersion` by sequence within the same turn; a missing marker or idle boundary yields `unknown`. A marker is a label, not authenticated provenance.
