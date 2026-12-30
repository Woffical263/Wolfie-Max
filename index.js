require("dotenv").config();

const {
  Client,
  GatewayIntentBits,
  Events,
  MessageFlags
} = require("discord.js");
const { askAI } = require("./ai/manager");
const { SYSTEM_PROMPT } = require("./ai/prompts");

const required = ["DISCORD_TOKEN", "CLIENT_ID"];
const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

// Short-lived in-memory context for the first version.
// This resets when the bot restarts; persistent memory will be added separately.
const conversations = new Map();
const MAX_HISTORY_MESSAGES = 12;

client.once(Events.ClientReady, (readyClient) => {
  console.log(`Wolfie Max is online as ${readyClient.user.tag}`);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  if (interaction.commandName !== "ai") return;

  const prompt = interaction.options.getString("message", true).trim();
  if (!prompt) {
    return interaction.reply({
      content: "Please enter a message for me.",
      flags: MessageFlags.Ephemeral
    });
  }

  await interaction.deferReply();

  const key = `${interaction.guildId || "dm"}:${interaction.user.id}`;
  const history = conversations.get(key) || [];
  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    ...history,
    { role: "user", content: prompt }
  ];

  try {
    const result = await askAI(messages);
    const updated = [
      ...history,
      { role: "user", content: prompt },
      { role: "assistant", content: result.text }
    ].slice(-MAX_HISTORY_MESSAGES);

    conversations.set(key, updated);

    const reply = result.text.length > 1900
      ? `${result.text.slice(0, 1890)}…`
      : result.text;

    await interaction.editReply(`${reply}\n\n— ${result.provider}`);
  } catch (error) {
    console.error("AI request failed:", error.providerErrors || error.message);
    await interaction.editReply(
      "I'm temporarily unable to reach an AI provider. Please try again in a little while."
    );
  }
});

client.login(process.env.DISCORD_TOKEN);
