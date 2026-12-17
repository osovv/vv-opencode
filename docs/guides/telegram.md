# Using OpenCode from Telegram

The bridge runs inside the OpenCode server. It sends session activity to
your private bot chat and lets you answer questions and approve permissions
there. Only connect a bot and account you control.

1. Create a bot with `@BotFather` and enable topics in private chats.
2. Set `TELEGRAM_BOT_TOKEN` in the OpenCode server environment. Never commit the token.
3. Merge this section into your global `vvoc.json`, replacing `123456789`
   with your numeric Telegram user ID:

```json
{
  "telegram": {
    "enabled": true,
    "botToken": "${TELEGRAM_BOT_TOKEN}",
    "allowedUserIds": [123456789]
  }
}
```

Restart OpenCode and message the bot. Use `/new` in **General** to start
a task. Each top-level session gets a topic; its subagents appear there
too. Use `/help` for other actions.

**Older topics and their Telegram history are deleted** as new sessions
exceed `maxTopics` (20 by default). Don't use the chat as an archive.

If the bot doesn't respond, check `vvoc telegram status` and `vvoc telegram log`.
