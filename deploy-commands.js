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
    .addStringOption(option => option.setName("message").setDescription("What would you like to ask?").setRequired(true).setMaxLength(1800))
    .addBooleanOption(option => option.setName("ephemeral").setDescription("Only show the response to you (default: no)")),
  new SlashCommandBuilder()
    .setName("summarize")
    .setDescription("Summarize recent messages in this channel")
    .addStringOption(option => option.setName("length").setDescription("How detailed the summary should be").setRequired(false).addChoices({ name: "Short", value: "short" }, { name: "Balanced", value: "balanced" }, { name: "Detailed", value: "detailed" }))
    .addIntegerOption(option => option.setName("messages").setDescription("How many recent messages to review (10-80)").setMinValue(10).setMaxValue(80))
    .addBooleanOption(option => option.setName("ephemeral").setDescription("Only show the summary to you (default: yes)")),
  new SlashCommandBuilder()
    .setName("catchup")
    .setDescription("Catch up on messages since your previous catch-up in this channel")
    .addStringOption(option => option.setName("length").setDescription("How detailed the catch-up should be").setRequired(false).addChoices({ name: "Short", value: "short" }, { name: "Balanced", value: "balanced" }, { name: "Detailed", value: "detailed" }))
    .addIntegerOption(option => option.setName("messages").setDescription("Maximum messages to review (10-80)").setMinValue(10).setMaxValue(80))
    .addBooleanOption(option => option.setName("ephemeral").setDescription("Only show the catch-up to you (default: yes)")),
  new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check Wolfie's response time and Discord gateway latency")
    .addBooleanOption(option => option.setName("ephemeral").setDescription("Only show the result to you (default: no)")),
  new SlashCommandBuilder()
    .setName("settings")
    .setDescription("Open the interactive Wolfie Max settings dashboard")
    .addBooleanOption(option => option.setName("ephemeral").setDescription("Only show the dashboard to you (default: no)")),
  new SlashCommandBuilder()
    .setName("privacy")
    .setDescription("Opt out of shared AI conversation context in this server")
    .addBooleanOption(option => option.setName("opt_out").setDescription("True to opt out; false to opt back in").setRequired(true)),
  new SlashCommandBuilder()
    .setName("serverprivacy")
    .setDescription("Enable or disable shared AI conversation context")
    .addBooleanOption(option => option.setName("enabled").setDescription("Whether shared conversation context is enabled").setRequired(true)),
  new SlashCommandBuilder()
    .setName("safety")
    .setDescription("Server owner settings for action confirmations")
    .addBooleanOption(option => option.setName("confirmations").setDescription("Require confirmation before destructive or sensitive actions").setRequired(true)),
  new SlashCommandBuilder()
    .setName("personality")
    .setDescription("Set a custom personality for Wolfie Max in this server")
    .addStringOption(option => option.setName("instructions").setDescription("Describe Wolfie's personality, tone, and style (or enter reset)").setRequired(true).setMaxLength(1000)),
  new SlashCommandBuilder()
    .setName("memory")
    .setDescription("Manage persistent facts Wolfie can remember about this server")
    .addStringOption(option => option.setName("action").setDescription("What to do with server memory").setRequired(true)
      .addChoices(
        { name: "Remember a fact", value: "remember" },
        { name: "List saved facts", value: "list" },
        { name: "Forget a fact", value: "forget" }
      ))
    .addStringOption(option => option.setName("fact").setDescription("The fact to remember").setRequired(false).setMaxLength(500))
    .addIntegerOption(option => option.setName("memory_id").setDescription("The ID of the fact to forget").setRequired(false).setMinValue(1)),
  new SlashCommandBuilder()
    .setName("purge")
    .setDescription("Delete a number of recent messages from this channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(option => option.setName("amount").setDescription("Number of messages to delete (1-100)").setRequired(true).setMinValue(1).setMaxValue(100)),
  new SlashCommandBuilder()
    .setName("modlog")
    .setDescription("Configure Wolfie Max's moderation action log")
    .addBooleanOption(option => option.setName("enabled").setDescription("Enable or disable moderation logs").setRequired(true))
    .addChannelOption(option => option.setName("channel").setDescription("Text channel for moderation logs").setRequired(false).addChannelTypes(ChannelType.GuildText)),
  new SlashCommandBuilder()
    .setName("rank")
    .setDescription("View your or another member's XP and level")
    .addUserOption(option => option.setName("user").setDescription("Member whose rank to view").setRequired(false))
    .addBooleanOption(option => option.setName("ephemeral").setDescription("Only show the result to you (default: no)")),
  new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("View the server XP leaderboard")
    .addBooleanOption(option => option.setName("ephemeral").setDescription("Only show the result to you (default: no)")),
  new SlashCommandBuilder()
    .setName("globalleaderboard")
    .setDescription("View the combined XP leaderboard across Wolfie's servers")
    .addBooleanOption(option => option.setName("ephemeral").setDescription("Only show the result to you (default: no)")),
  new SlashCommandBuilder()
    .setName("xpconfig")
    .setDescription("Configure the server XP system")
    .addBooleanOption(option => option.setName("enabled").setDescription("Enable or disable XP").setRequired(true))
    .addIntegerOption(option => option.setName("min_xp").setDescription("Minimum XP per eligible message (5-25)").setMinValue(5).setMaxValue(25))
    .addIntegerOption(option => option.setName("max_xp").setDescription("Maximum XP per eligible message (10-50)").setMinValue(10).setMaxValue(50))
    .addIntegerOption(option => option.setName("cooldown").setDescription("Seconds between XP awards per member (30-300)").setMinValue(30).setMaxValue(300))
    .addBooleanOption(option => option.setName("announce").setDescription("Announce when members level up"))
    .addChannelOption(option => option.setName("channel").setDescription("Optional level-up announcement channel").addChannelTypes(ChannelType.GuildText)),
  new SlashCommandBuilder()
    .setName("welcome")
    .setDescription("Configure server welcome messages and automatic roles")
    .addSubcommand(sub => sub.setName("setup").setDescription("Set up the welcome message")
      .addChannelOption(option => option.setName("channel").setDescription("Text channel for welcome messages").setRequired(true).addChannelTypes(ChannelType.GuildText))
      .addStringOption(option => option.setName("message").setDescription("Welcome text; supports {user}, {username}, {server}, {memberCount}").setRequired(true).setMaxLength(1800))
      .addRoleOption(option => option.setName("autorole").setDescription("Optional role to give new members").setRequired(false))
      .addStringOption(option => option.setName("instructions").setDescription("Optional onboarding instructions appended to the welcome").setRequired(false).setMaxLength(800)))
    .addSubcommand(sub => sub.setName("test").setDescription("Send a preview of the current welcome message"))
    .addSubcommand(sub => sub.setName("disable").setDescription("Disable welcome messages and automatic role assignment")),
  new SlashCommandBuilder()
    .setName("smartmod")
    .setDescription("Configure review-only smart moderation alerts")
    .addBooleanOption(option => option.setName("enabled").setDescription("Enable or disable smart moderation").setRequired(true))
    .addBooleanOption(option => option.setName("respond").setDescription("Have Wolfie post a warning in the triggering channel"))
    .addBooleanOption(option => option.setName("repeated").setDescription("Detect repeated identical messages"))
    .addBooleanOption(option => option.setName("bursts").setDescription("Detect rapid message bursts"))
    .addBooleanOption(option => option.setName("mentions").setDescription("Detect mass user mentions"))
    .addIntegerOption(option => option.setName("repeat_count").setDescription("Repeated messages needed to alert (3-10)").setMinValue(3).setMaxValue(10))
    .addIntegerOption(option => option.setName("burst_count").setDescription("Messages needed for a burst alert (4-20)").setMinValue(4).setMaxValue(20))
    .addIntegerOption(option => option.setName("burst_seconds").setDescription("Time window for burst detection (5-30 seconds)").setMinValue(5).setMaxValue(30))
    .addIntegerOption(option => option.setName("mention_count").setDescription("Distinct mentions needed to alert (2-20)").setMinValue(2).setMaxValue(20))
    .addIntegerOption(option => option.setName("cooldown").setDescription("Alert cooldown per member and alert type (30-600 seconds)").setMinValue(30).setMaxValue(600)),
  new SlashCommandBuilder()
    .setName("voice")
    .setDescription("Talk with Wolfie Max in a voice channel")
    .addSubcommand(sub => sub.setName("join").setDescription("Invite Wolfie to your current voice channel"))
    .addSubcommand(sub => sub.setName("leave").setDescription("Disconnect Wolfie from voice"))
    .addSubcommand(sub => sub.setName("consent").setDescription("Opt in to having your speech processed by Wolfie"))
    .addSubcommand(sub => sub.setName("revoke").setDescription("Stop Wolfie from processing your speech"))
    .addSubcommand(sub => sub.setName("status").setDescription("Check voice connection and consent status"))
    .addSubcommand(sub => sub.setName("setvoice").setDescription("Choose Wolfie's voice for this server session")
      .addStringOption(option => option.setName("voice").setDescription("Voice to use").setRequired(true)
        .addChoices(
          { name: "Austin", value: "austin" },
          { name: "Daniel", value: "daniel" },
          { name: "Troy", value: "troy" },
          { name: "Autumn", value: "autumn" },
          { name: "Diana", value: "diana" },
          { name: "Hannah", value: "hannah" }
        ))),
  new SlashCommandBuilder()
    .setName("music")
    .setDescription("Play uploaded audio files in Wolfie's voice channel")
    .addSubcommand(sub => sub.setName("join").setDescription("Join your voice channel for music only"))
    .addSubcommand(sub => sub.setName("leave").setDescription("Leave voice when using music-only mode"))
    .addSubcommand(sub => sub.setName("play").setDescription("Add an uploaded audio file to the music queue")
      .addAttachmentOption(option => option.setName("file").setDescription("Audio file (MP3, WAV, OGG, M4A, AAC, or FLAC; max 20 MB, up to 5 minutes)").setRequired(true)))
    .addSubcommand(sub => sub.setName("pause").setDescription("Pause the current track"))
    .addSubcommand(sub => sub.setName("resume").setDescription("Resume the current track"))
    .addSubcommand(sub => sub.setName("skip").setDescription("Skip the current track"))
    .addSubcommand(sub => sub.setName("stop").setDescription("Stop playback and clear the queue"))
    .addSubcommand(sub => sub.setName("queue").setDescription("Show the current track and upcoming uploads")),
  new SlashCommandBuilder()
    .setName("connect4")
    .setDescription("Play Connect 4 against Wolfie or challenge another member")
    .addUserOption(option => option.setName("opponent").setDescription("Challenge another server member (optional)").setRequired(false)),
  new SlashCommandBuilder()
    .setName("tictactoe")
    .setDescription("Play Tic-Tac-Toe against Wolfie or another member")
    .addUserOption(option => option.setName("opponent").setDescription("Challenge another server member (optional)").setRequired(false)),
  new SlashCommandBuilder()
    .setName("rps")
    .setDescription("Play Rock Paper Scissors against Wolfie Max")
    .addStringOption(option => option.setName("choice").setDescription("Choose your move").setRequired(true)
      .addChoices(
        { name: "🪨 Rock", value: "rock" },
        { name: "📄 Paper", value: "paper" },
        { name: "✂️ Scissors", value: "scissors" }
      )),
  new SlashCommandBuilder()
    .setName("status")
    .setDescription("Show Wolfie Max service configuration and runtime status")
    .addBooleanOption(option => option.setName("ephemeral").setDescription("Only show the result to you (default: no)")),
  new SlashCommandBuilder()
    .setName("bypass")
    .setDescription("Manage the server Manage Server permission bypass list")
    .addStringOption(option => option.setName("action").setDescription("Add, remove, or list bypasses").setRequired(true).addChoices({ name: "Add member", value: "add" }, { name: "Remove member", value: "remove" }, { name: "List members", value: "list" }))
    .addUserOption(option => option.setName("member").setDescription("Member to add or remove").setRequired(false)),
  new SlashCommandBuilder()
    .setName("autopilot")
    .setDescription("Enable or disable Smart Autopilot in a channel")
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
