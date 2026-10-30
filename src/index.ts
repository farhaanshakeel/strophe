import { Client, Events, GatewayIntentBits } from "discord.js";
import { loadConfig } from "./config";
import { ProfileDatabase } from "./database";
import { executePing } from "./commands/ping";
import { executeProfile } from "./commands/profile";

async function start(): Promise<void> {
  const config = loadConfig();
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  const database = new ProfileDatabase();
  let shuttingDown = false;

  client.once(Events.ClientReady, (readyClient) => {
    console.log(`Ready as ${readyClient.user.tag}`);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) {
      return;
    }

    try {
      if (interaction.commandName === "ping") {
        await executePing(interaction);
      } else if (interaction.commandName === "profile") {
        await executeProfile(interaction, database);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Command handling failed: ${message}`);
    }
  });

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    console.log(`Received ${signal}; shutting down.`);
    client.destroy();
    database.close();
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  await client.login(config.token);
}

start().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Startup failed: ${message}`);
  process.exitCode = 1;
});
