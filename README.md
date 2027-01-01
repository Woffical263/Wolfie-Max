# Wolfie Max

A Discord AI assistant with provider fallback and server-management tools.

## Provider order

1. Groq (primary)
2. OpenRouter (backup)
3. Cloudflare Workers AI (final fallback)

## Setup

1. Install Node.js 24.17 or newer (required by the current Discord voice library).
2. Run `npm install`.
3. Copy `.env.example` to `.env` and fill in your private credentials.
4. Invite the Discord application with the `bot` and `applications.commands` scopes, granting only the permissions the bot needs.
5. Run `npm run deploy-commands` once, or start the bot to register the slash commands.
6. Run `npm start`.

Never commit your real `.env` file or share API keys and bot tokens.

## Features

- `/ai` chat command.
- Short-term conversation context shared within each server channel; direct messages remain private per user. This in-memory context resets when the bot restarts.
- Groq → OpenRouter → Cloudflare provider fallback.
- Live web search through Tavily (primary), Serper (backup), and Wikipedia (final no-key fallback) for explicit lookups and current information. If Tavily errors, is unconfigured, rate-limited, or returns no usable results, Wolfie tries Serper; if that also fails, it searches Wikipedia. Wikipedia is an encyclopedia fallback, not a replacement for broad web search or breaking-news coverage. Search results are summarized with source links.
- Per-server reply formatting: automatic, normal messages, or embeds.
- Per-server response style: Bot-like (concise and structured) or Natural (relaxed and conversational); defaults to Natural.
- Per-server personality presets: Friendly, Professional, Funny, or Strict.
- Custom per-server personality instructions through `/personality`; server managers can reset them with `instructions:reset`.
- Persistent server memory through `/memory` (remember, list, forget). Only managers can manage facts; Wolfie does not automatically store conversations, and each server is limited to 50 saved facts.
- `/status` diagnostics showing configured AI, search, and GIF providers without revealing credentials; this reports configuration, not live provider uptime.
- Better conversational continuity using a small window of recent channel messages, while excluding members who opted out and respecting the server-wide shared-context setting.
- Configurable moderation action logging through `/modlog`; successful Wolfie-issued timeouts, kicks, and bans can be recorded in a manager-selected text channel. It can also flag repeated identical messages for staff review. These are alerts and logs, not automatic punishments.
- Members can use `/privacy opt_out:true` to exclude their messages from shared AI context, or opt back in. Server managers can use `/serverprivacy enabled:false` to disable shared context for the whole server; individual opt-outs are always respected.
- Wolfie can use available custom server emojis naturally in responses.
- Occasional context-aware GIF replies through KLIPY, using its high content-safety filter, direct media URLs, and required attribution. Configure `KLIPY_API_KEY` in the hosting environment to enable it; the feature stays off when the key is missing.
- Smart Autopilot with Quiet, Balanced, Active, and Adaptive participation modes.
- Live Discord voice chat through `/voice join`, `/voice consent`, `/voice revoke`, `/voice status`, and `/voice leave`. Audio is processed only for members who explicitly opt in, sent to Groq for speech transcription and speech generation, and not saved as recordings or transcripts. Voice consent resets when the bot disconnects or restarts. Each voice turn is limited to 12 seconds, and `/voice revoke` cancels an in-progress transcription where possible. Server-wide shared-context privacy must be enabled for voice AI processing. Playback uses the Troy voice persona with a calm, measured, low-pitched vocal direction, plus local FFmpeg pitch and tempo adjustment. Set `GROQ_TTS_SPEED` (default `0.75`; lower is slower) and `GROQ_TTS_PITCH` (default `0.92`; lower is deeper) in the hosting environment to tune playback.
- Balanced, Active, and Adaptive Autopilot can add occasional context-matched emoji reactions in the selected channel; Quiet mode does not. Reactions use per-user and per-channel cooldowns, check the bot's Add Reactions permission, and respect individual privacy opt-outs.
- Direct mentions, replies to Wolfie Max, and pending confirmations work in every server text channel, even when Autopilot is disabled.
- Conversational channel and category creation, renaming, and deletion.
- Role creation, renaming, deletion, and supported per-channel role permission changes.
- Member timeout, kick, and ban actions with permission checks, role-hierarchy checks, and explicit confirmation.
- Destructive and sensitive actions normally require confirmation within 60 seconds. The Discord server owner can use `/safety` to turn confirmation prompts off or on; Discord permissions and role-hierarchy checks always remain enforced. Ban actions do not delete message history.

## Autopilot modes

- **Quiet:** longer cooldowns and only clear questions or requests.
- **Balanced:** selective participation when Wolfie can add value.
- **Active:** shorter cooldowns and more conversational participation, without replying to every message.
- **Adaptive:** considers recent conversation activity, whether someone already answered, and whether an unsolicited reply would interrupt the discussion.

Autopilot must be enabled in a text channel by a member with Manage Server permission. Unsolicited Autopilot participation is limited to that channel and is conversation-only; it cannot execute server-management actions. Direct mentions, replies to Wolfie Max, and pending confirmations work in every server text channel and bypass Autopilot cooldowns.

## Interactive settings dashboard

Use `/settings` to open the interactive, private settings dashboard. It includes AI & Personality, Privacy, Safety, Autopilot, Moderation, Memory, and System Status pages. Buttons save supported changes immediately. Server-wide settings require Manage Server; action-confirmation controls remain restricted to the Discord server owner; each member can manage their own privacy opt-out. Use `/personality`, `/autopilot`, `/modlog`, and `/memory` for settings that need text or channel input.

## Server customization and memory

Use `/personality instructions:<text>` to give Wolfie a server-specific tone or character. Use `instructions:reset` to clear those custom instructions and return to the selected preset. Custom instructions cannot override safety, privacy, accuracy, or Discord permission checks.

Use `/memory action:remember fact:<text>` to save a server fact, `/memory action:list` to review saved facts, and `/memory action:forget memory_id:<id>` to remove one. Only members with Manage Server can manage persistent facts. Facts are stored locally in `data/server-memory.json`, are scoped to their server, and are limited to 50 entries per server. Wolfie does not automatically save conversations.

Use `/modlog enabled:true channel:<text-channel>` to configure a moderation log, or `/modlog enabled:false` to disable it. The log records successful timeout, kick, and ban actions performed by Wolfie. It does not automatically punish members.

Use `/status` to see whether provider keys are configured and view bot uptime. This is a configuration check, not a live API health test.

## Safety

Wolfie Max checks the requesting member's Discord permissions and the bot's permissions before management actions. Role and member hierarchy restrictions are enforced by the application and Discord. Only the Discord server owner can use `/safety` to control confirmation prompts. Turning prompts off does not disable permission checks, role hierarchy checks, or Discord's own restrictions. Review the bot's role position and permissions in each server before enabling management features.

## Web search

Set `TAVILY_API_KEY` in the hosting environment for primary web search and `SERPER_API_KEY` for backup search. Wikipedia is included as a third, no-key fallback. Serper provides 2,500 free queries at signup with no credit card required, according to its current website; paid credits are optional. Wolfie searches when a user explicitly asks it to look something up or asks for time-sensitive information. If Tavily is unavailable, rate-limited, unconfigured, or returns no usable results, Wolfie automatically tries Serper. If Serper also fails or returns no usable results, Wolfie tries Wikipedia's official MediaWiki search API. Wikipedia is a narrower encyclopedia source, so it may not help with breaking news, niche sites, or information not covered by Wikipedia. Wolfie uses a small set of search-result snippets, treats page content as untrusted input, and includes source links in its answer. If all three providers fail, Wolfie reports that live search is temporarily unavailable.


## KLIPY GIF integration

Set `KLIPY_API_KEY` in the hosting environment. Wolfie may attach an occasional reaction GIF when a reply naturally fits a humorous, celebratory, surprised, or sympathetic moment. GIFs are limited by an eight-minute per-channel cooldown and a low selection probability.

The integration uses KLIPY's GIF Search API with the high content filter, requests GIF format, displays the returned media URL directly, includes "Powered by KLIPY" attribution, and registers shares with KLIPY. Keep the API key private. Testing keys are rate-limited; request production access through the KLIPY Partner Panel when ready.


When a member explicitly asks for a GIF, Wolfie searches KLIPY for one instead of relying on the model to invent an image link. Automatic reaction GIFs remain occasional and cooldown-limited.
