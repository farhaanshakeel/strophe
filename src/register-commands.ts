import { REST, Routes } from "discord.js";
import { loadDiscordConfig } from "./config";
import { pingCommand } from "./commands/ping";
import { profileCommand } from "./commands/profile";
import { embedCommand } from "./commands/embed";
import { spointsCommand } from "./commands/spoints";
import { messageCommand } from "./commands/message";
import { contestsCommand } from "./commands/contests";
import { buttonCommand } from "./commands/buttons";
import { forumPostCommand } from "./commands/forum-post";

async function registerCommands(): Promise<void> {
  const config = loadDiscordConfig();
  const rest = new REST({ version: "10" }).setToken(config.token);

  await rest.put(
    Routes.applicationGuildCommands(config.clientId, config.guildId),
    {
      body: [
        pingCommand.toJSON(),
        profileCommand.toJSON(),
        embedCommand.toJSON(),
        spointsCommand.toJSON(),
        messageCommand.toJSON(),
        contestsCommand.toJSON(),
        buttonCommand.toJSON(),
        forumPostCommand.toJSON(),
      ],
    },
  );

  console.log("Registered guild slash commands.");
}

registerCommands().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Command registration failed: ${message}`);
  process.exitCode = 1;
});
