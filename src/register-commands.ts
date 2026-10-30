import { REST, Routes } from "discord.js";
import { loadConfig } from "./config";
import { pingCommand } from "./commands/ping";
import { profileCommand } from "./commands/profile";

async function registerCommands(): Promise<void> {
  const config = loadConfig();
  const rest = new REST({ version: "10" }).setToken(config.token);

  await rest.put(
    Routes.applicationGuildCommands(config.clientId, config.guildId),
    { body: [pingCommand.toJSON(), profileCommand.toJSON()] },
  );

  console.log("Registered guild slash commands.");
}

registerCommands().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Command registration failed: ${message}`);
  process.exitCode = 1;
});
