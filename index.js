console.log("[Wolfie Max] Booting index.js...");
require("dotenv").config();

process.on("uncaughtException", (error) => {
  console.error("[Wolfie Max] Uncaught exception:", error);
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  console.error("[Wolfie Max] Unhandled rejection:", reason);
});

const {
  Client,
  GatewayIntentBits,
  Events,
  MessageFlags,
  REST,
  Routes,
  SlashCommandBuilder
} = require("discord.js");
const { askAI } = require("./ai/manager");
const { SYSTEM_PROMPT } = require("./ai/prompts");

console.log("[Wolfie Max] Dependencies loaded.");

const required = ["DISCORD_TOKEN", "CLIENT_ID"];
const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`[Wolfie Max] Missing environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

const commands = [
  new SlashCommandBuilder()
    .setName("ai")
    .setDescription("Chat with Wolfie Max")
    .addStringOption((option) =>
      option
        .setName("message")
        .setDescription("What would you like to ask?")
        .setRequired(true)
        .setMaxLength(1800)
    )
    .toJSON()
];

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

const conversations = new Map();
const MAX_HISTORY_MESSAGES = 12;

client.once(Events.ClientReady, (readyClient) => {
  console.log(`[Wolfie Max] Online as ${readyClient.user.tag}`);
});

client.on(Events.Error, (error) => {
  console.error("[Wolfie Max] Discord client error:", error);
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
    console.error("[Wolfie Max] AI request failed:", error.providerErrors || error.message);
    await interaction.editReply(
      "I'm temporarily unable to reach an AI provider. Please try again in a little while."
    );
  }
});

async function start() {
  console.log("[Wolfie Max] Registering slash commands...");
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);

  try {
    const registered = await rest.put(
      Routes.applicationCommands(process.env.CLIENT_ID),
      { body: commands }
    );
    console.log(`[Wolfie Max] Successfully registered ${registered.length} global slash command(s).`);
  } catch (error) {
    console.error("[Wolfie Max] Slash command registration failed:", error);
    throw error;
  }

  console.log("[Wolfie Max] Connecting to Discord...");
  await client.login(process.env.DISCORD_TOKEN);
}

start().catch((error) => {
  console.error("[Wolfie Max] Startup failed:", error);
  process.exit(1);
});
