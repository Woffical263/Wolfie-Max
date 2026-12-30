require("dotenv").config();

const { REST, Routes, SlashCommandBuilder } = require("discord.js");

if (!process.env.DISCORD_TOKEN || !process.env.CLIENT_ID) {
  throw new Error("DISCORD_TOKEN and CLIENT_ID must be set.");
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

const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);

(async () => {
  try {
    await rest.put(
      Routes.applicationCommands(process.env.CLIENT_ID),
      { body: commands }
    );
    console.log("Successfully registered Wolfie Max slash commands.");
  } catch (error) {
    console.error("Failed to register slash commands:", error);
    process.exitCode = 1;
  }
})();
