console.log("[Wolfie Max] Booting index.js...");
require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
process.on("uncaughtException", (error) => {
  console.error("[Wolfie Max] Uncaught exception:", error);
  process.exit(1);
});
process.on("unhandledRejection", (reason) => {
  console.error("[Wolfie Max] Unhandled rejection:", reason);
});

const {
  Client, GatewayIntentBits, Events, MessageFlags, EmbedBuilder, REST, Routes,
  SlashCommandBuilder, PermissionFlagsBits, ChannelType
} = require("discord.js");
const { askAI } = require("./ai/manager");
const { SYSTEM_PROMPT } = require("./ai/prompts");

console.log("[Wolfie Max] Dependencies loaded.");

const required = ["DISCORD_TOKEN", "CLIENT_ID"];
const missing = required.filter((name) => !process.env[name]);
if (missing.length) {
  console.error("[Wolfie Max] Missing environment variables: " + missing.join(", "));
  process.exit(1);
}

const dataDir = path.join(__dirname, "data");
const settingsPath = path.join(dataDir, "guild-settings.json");
const guildSettings = new Map();

function loadSettings() {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    if (!fs.existsSync(settingsPath)) return;
    const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    for (const [guildId, settings] of Object.entries(parsed)) {
      guildSettings.set(guildId, {
        outputMode: ["auto", "messages", "embeds"].includes(settings.outputMode) ? settings.outputMode : "auto",
        autopilotChannelId: typeof settings.autopilotChannelId === "string" ? settings.autopilotChannelId : null
      });
    }
  } catch (error) {
    console.error("[Wolfie Max] Could not load guild settings:", error.message);
  }
}

function saveSettings() {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(Object.fromEntries(guildSettings), null, 2));
}

function getSettings(guildId) {
  if (!guildSettings.has(guildId)) guildSettings.set(guildId, { outputMode: "auto", autopilotChannelId: null });
  return guildSettings.get(guildId);
}

function splitMessage(text, limit = 1900) {
  const chunks = [];
  let remaining = text;
  while (remaining.length > limit) {
    let splitAt = remaining.lastIndexOf("\n", limit);
    if (splitAt < limit * 0.5) splitAt = remaining.lastIndexOf(" ", limit);
    if (splitAt < limit * 0.5) splitAt = limit;
    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt).trimStart();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

const commands = [
  new SlashCommandBuilder()
    .setName("ai")
    .setDescription("Chat with Wolfie Max")
    .addStringOption(option => option.setName("message").setDescription("What would you like to ask?").setRequired(true).setMaxLength(1800)),
  new SlashCommandBuilder()
    .setName("settings")
    .setDescription("Configure Wolfie Max for this server")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(option => option.setName("mode").setDescription("How Wolfie Max should format replies").setRequired(true)
      .addChoices(
        { name: "Automatic", value: "auto" },
        { name: "Normal messages", value: "messages" },
        { name: "Embeds only", value: "embeds" }
      )),
  new SlashCommandBuilder()
    .setName("autopilot")
    .setDescription("Enable or disable Smart Autopilot in a channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption(option => option.setName("channel").setDescription("The text channel for Autopilot").setRequired(true).addChannelTypes(ChannelType.GuildText))
    .addBooleanOption(option => option.setName("enabled").setDescription("Turn Autopilot on or off").setRequired(true))
].map(command => command.toJSON());

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]
});

loadSettings();

const conversations = new Map();
const MAX_HISTORY_MESSAGES = 12;
const autopilotCooldowns = new Map();
const AUTOPILOT_COOLDOWN_MS = 30000;

client.once(Events.ClientReady, readyClient => {
  console.log("[Wolfie Max] Online as " + readyClient.user.tag);
});
client.on(Events.Error, error => console.error("[Wolfie Max] Discord client error:", error));

async function getAIReply(guildId, userId, prompt) {
  const key = (guildId || "dm") + ":" + userId;
  const history = conversations.get(key) || [];
  const result = await askAI([
    { role: "system", content: SYSTEM_PROMPT },
    ...history,
    { role: "user", content: prompt }
  ]);
  conversations.set(key, [
    ...history,
    { role: "user", content: prompt },
    { role: "assistant", content: result.text }
  ].slice(-MAX_HISTORY_MESSAGES));
  return result;
}

async function sendFormattedReply(target, guildId, text) {
  const mode = guildId ? getSettings(guildId).outputMode : "auto";
  const chunks = splitMessage(text, mode === "embeds" ? 4000 : 1900);
  for (const chunk of chunks) {
    if (mode === "embeds") {
      await target.send({ embeds: [new EmbedBuilder().setColor(0x3498db).setDescription(chunk)] });
    } else {
      await target.send(chunk);
    }
  }
}

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "settings") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: "You need the Manage Server permission to change settings.", flags: MessageFlags.Ephemeral });
    }
    const mode = interaction.options.getString("mode", true);
    getSettings(interaction.guildId).outputMode = mode;
    saveSettings();
    const labels = { auto: "Automatic", messages: "Normal messages", embeds: "Embeds only" };
    return interaction.reply({ content: "Wolfie Max reply mode is now **" + labels[mode] + "**.", flags: MessageFlags.Ephemeral });
  }

  if (interaction.commandName === "autopilot") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: "You need the Manage Server permission to configure Autopilot.", flags: MessageFlags.Ephemeral });
    }
    const channel = interaction.options.getChannel("channel", true);
    const enabled = interaction.options.getBoolean("enabled", true);
    const settings = getSettings(interaction.guildId);
    settings.autopilotChannelId = enabled ? channel.id : null;
    saveSettings();
    return interaction.reply({
      content: enabled
        ? "Smart Autopilot is enabled in <#" + channel.id + ">. It responds to questions or mentions, with a 30-second cooldown between replies."
        : "Smart Autopilot is disabled.",
      flags: MessageFlags.Ephemeral
    });
  }

  if (interaction.commandName !== "ai") return;
  const prompt = interaction.options.getString("message", true).trim();
  if (!prompt) return interaction.reply({ content: "Please enter a message for me.", flags: MessageFlags.Ephemeral });

  await interaction.deferReply();
  try {
    const result = await getAIReply(interaction.guildId, interaction.user.id, prompt);
    const mode = interaction.guildId ? getSettings(interaction.guildId).outputMode : "auto";
    const chunks = splitMessage(result.text, mode === "embeds" ? 4000 : 1900);
    if (mode === "embeds") {
      await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0x3498db).setDescription(chunks[0] || "No response.")] });
      for (const chunk of chunks.slice(1)) await interaction.followUp({ embeds: [new EmbedBuilder().setColor(0x3498db).setDescription(chunk)] });
    } else {
      await interaction.editReply(chunks[0] || "No response.");
      for (const chunk of chunks.slice(1)) await interaction.followUp(chunk);
    }
  } catch (error) {
    console.error("[Wolfie Max] AI request failed:", error.providerErrors || error.message);
    await interaction.editReply("I'm temporarily unable to reach an AI provider. Please try again in a little while.");
  }
});

client.on(Events.MessageCreate, async message => {
  if (!message.guild || message.author.bot || !message.content) return;
  const settings = getSettings(message.guild.id);
  if (!settings.autopilotChannelId || message.channel.id !== settings.autopilotChannelId) return;

  const mentioned = message.mentions.has(client.user);
  const looksLikeQuestion = message.content.trim().endsWith("?") || /\b(wolfie|max)\b/i.test(message.content);
  if (!mentioned && !looksLikeQuestion) return;

  const now = Date.now();
  const lastReply = autopilotCooldowns.get(message.channel.id) || 0;
  if (now - lastReply < AUTOPILOT_COOLDOWN_MS) return;
  autopilotCooldowns.set(message.channel.id, now);

  const prompt = message.content.replace(new RegExp("<@!?" + client.user.id + ">", "g"), "").trim();
  if (!prompt) return;

  try {
    await message.channel.sendTyping();
    const result = await getAIReply(message.guild.id, message.author.id, prompt);
    await sendFormattedReply(message.channel, message.guild.id, result.text);
  } catch (error) {
    console.error("[Wolfie Max] Autopilot request failed:", error.providerErrors || error.message);
  }
});

async function start() {
  console.log("[Wolfie Max] Registering slash commands...");
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  const registered = await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: commands });
  console.log("[Wolfie Max] Successfully registered " + registered.length + " global slash command(s).");
  console.log("[Wolfie Max] Connecting to Discord...");
  await client.login(process.env.DISCORD_TOKEN);
}

start().catch(error => {
  console.error("[Wolfie Max] Startup failed:", error);
  process.exit(1);
});
