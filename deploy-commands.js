require("dotenv").config();

const {
  REST, Routes, SlashCommandBuilder, PermissionFlagsBits, ChannelType
} = require("discord.js");

if (!process.env.DISCORD_TOKEN || !process.env.CLIENT_ID) {
  throw new Error("DISCORD_TOKEN and CLIENT_ID must be set.");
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
      ))
    .addStringOption(option => option.setName("style").setDescription("Response style").setRequired(false)
      .addChoices(
        { name: "Bot-like", value: "bot" },
        { name: "Natural", value: "natural" }
      ))
    .addStringOption(option => option.setName("personality").setDescription("Wolfie Max's personality").setRequired(false)
      .addChoices(
        { name: "Friendly", value: "friendly" },
        { name: "Professional", value: "professional" },
        { name: "Funny", value: "funny" },
        { name: "Strict", value: "strict" }
      )),
  new SlashCommandBuilder()
    .setName("safety")
    .setDescription("Server owner settings for action confirmations")
    .addBooleanOption(option => option.setName("confirmations").setDescription("Require confirmation before destructive or sensitive actions").setRequired(true)),
  new SlashCommandBuilder()
    .setName("autopilot")
    .setDescription("Enable or disable Smart Autopilot in a channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addChannelOption(option => option.setName("channel").setDescription("The text channel for Autopilot").setRequired(true).addChannelTypes(ChannelType.GuildText))
    .addBooleanOption(option => option.setName("enabled").setDescription("Turn Autopilot on or off").setRequired(true))
    .addStringOption(option => option.setName("activity").setDescription("How actively Wolfie should join conversations").setRequired(false)
      .addChoices(
        { name: "Quiet", value: "quiet" },
        { name: "Balanced", value: "balanced" },
        { name: "Active", value: "active" },
        { name: "Adaptive", value: "adaptive" }
      ))
].map(command => command.toJSON());

const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);

(async () => {
  try {
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: commands });
    console.log("Successfully registered " + commands.length + " Wolfie Max slash command(s).");
  } catch (error) {
    console.error("Failed to register Wolfie Max slash commands:", error);
    process.exitCode = 1;
  }
})();
