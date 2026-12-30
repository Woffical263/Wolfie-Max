# Wolfie Max

A Discord AI assistant with provider fallback.

## Provider order

1. Groq (primary)
2. OpenRouter (backup)
3. Cloudflare Workers AI (final fallback)

## Setup

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and fill in your private credentials.
4. Invite the Discord application with the `bot` and `applications.commands` scopes.
5. Run `npm run deploy-commands` once.
6. Run `npm start`.

Never commit your real `.env` file or share API keys and bot tokens.

## Current features

- `/ai` chat command.
- Short-lived conversation context in memory.
- Groq → OpenRouter → Cloudflare provider fallback.

Conversation context currently resets when the bot restarts. Persistent storage and server-management features will be added in later steps.
