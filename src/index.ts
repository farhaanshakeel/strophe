import {
  ActivityType,
  ChatInputCommandInteraction,
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
} from "discord.js";
import { createServer } from "node:http";
import { createChatActivityHandler } from "./chat-activity";
import { loadConfig } from "./config";
import { ProfileDatabase } from "./database";
import { executePing } from "./commands/ping";
import { executeProfile } from "./commands/profile";
import {
  executeEmbed,
  handleEmbedButton,
  handleEmbedChannelSelect,
  handleEmbedModal,
  handleEmbedPollButton,
} from "./commands/embed";
import { executeSPoints, handleSPointsButton } from "./commands/spoints";
import { executeMessage } from "./commands/message";
import { executeForumPost } from "./commands/forum-post";
import { executeContests } from "./commands/contests";
import { executeButtons, handleButtonAction } from "./commands/buttons";
import { deferSlashCommand } from "./interaction-ack";

async function executeSlashCommand(
  interaction: ChatInputCommandInteraction,
  client: Client,
  database: ProfileDatabase,
): Promise<void> {
  if (interaction.commandName === "ping") {
    await executePing(interaction);
  } else if (interaction.commandName === "profile") {
    await executeProfile(interaction, database);
  } else if (interaction.commandName === "embed") {
    await executeEmbed(interaction);
  } else if (interaction.commandName === "spoints") {
    await executeSPoints(interaction);
  } else if (interaction.commandName === "message") {
    await executeMessage(interaction);
  } else if (interaction.commandName === "forum-post") {
    await executeForumPost(interaction);
  } else if (interaction.commandName === "contests") {
    await executeContests(interaction, database);
  } else if (interaction.commandName === "button") {
    await executeButtons(interaction, client, database);
  } else {
    throw new Error(`Unsupported slash command /${interaction.commandName}.`);
  }
}

async function start(): Promise<void> {
  const config = loadConfig();
  const server = createServer((request, response) => {
    if (request.url === "/" || request.url === "/health") {
      response.writeHead(200, { "Content-Type": "text/plain" });
      response.end("OK");
      return;
    }

    response.writeHead(404);
    response.end("Not Found");
  });
  const port = Number(process.env.PORT) || 3000;
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once("error", onError);
    server.listen(port, "0.0.0.0", () => {
      server.off("error", onError);
      resolve();
    });
  });
  server.on("error", (error) => {
    console.error(`Health server failed: ${error.message}`);
  });
  console.log(`Health server listening on port ${port}.`);

  let database: ProfileDatabase;
  try {
    database = await ProfileDatabase.connect(
      config.mongodbUri,
      config.mongodbDatabase,
    );
  } catch (error: unknown) {
    await new Promise<void>((resolve, reject) => {
      server.close((closeError) => closeError ? reject(closeError) : resolve());
    });
    throw error;
  }
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });
  const handleChatActivity = createChatActivityHandler();
  let shuttingDown = false;

  client.once(Events.ClientReady, (readyClient) => {
    console.log(`Ready as ${readyClient.user.tag}`);
    readyClient.user.setPresence({
      status: "dnd",
      activities: [
        {
          name: "Custom Status",
          state: "To err is human; to forgive, divine",
          type: ActivityType.Custom,
        },
      ],
    });
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        console.log(`Received slash command /${interaction.commandName}.`);
        // Opening a modal is itself the initial response for /embed.
        const commandInteraction = interaction.commandName === "embed"
          ? interaction
          : await deferSlashCommand(interaction);
        await executeSlashCommand(commandInteraction, client, database);
        console.log(`Completed slash command /${interaction.commandName}.`);
        return;
      }

      if (interaction.isButton() && interaction.customId.startsWith("button-action:")) {
        await handleButtonAction(interaction, database);
      } else if (interaction.isButton() && interaction.customId.startsWith("embed-poll:")) {
        await handleEmbedPollButton(interaction, database);
      } else if (interaction.isButton() && interaction.customId.startsWith("embed:")) {
        await handleEmbedButton(interaction, client, database);
      } else if (interaction.isButton() && interaction.customId.startsWith("spoints:")) {
        await handleSPointsButton(interaction, database);
      } else if (
        interaction.isChannelSelectMenu() &&
        interaction.customId.startsWith("embed:")
      ) {
        await handleEmbedChannelSelect(interaction);
      } else if (interaction.isModalSubmit() && interaction.customId.startsWith("embed:")) {
        await handleEmbedModal(interaction);
      } else {
        return;
      }
    } catch (error: unknown) {
      const message = error instanceof Error
        ? error.stack ?? error.message
        : String(error);
      const commandContext = interaction.isChatInputCommand()
        ? ` for /${interaction.commandName}`
        : "";
      console.error(`Command handling failed${commandContext}: ${message}`);

      if (interaction.isRepliable()) {
        try {
          const response = {
            content: "Something went wrong while handling this interaction.",
          };
          if (interaction.deferred) {
            await interaction.editReply(response);
          } else if (interaction.replied) {
            await interaction.followUp(response);
          } else {
            await interaction.reply({
              ...response,
              flags: MessageFlags.Ephemeral,
            });
          }
        } catch (responseError: unknown) {
          const detail = responseError instanceof Error
            ? responseError.stack ?? responseError.message
            : String(responseError);
          console.error(`Interaction error response failed: ${detail}`);
        }
      }
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    try {
      await handleChatActivity(message);
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error(`Chat activity response failed: ${detail}`);
    }
  });

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    console.log(`Received ${signal}; shutting down.`);
    client.destroy();
    await Promise.all([
      new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      }),
      database.close(),
    ]);
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  try {
    console.log("Connecting to Discord...");
    await client.login(config.token);
  } catch (error: unknown) {
    client.destroy();
    await Promise.all([
      new Promise<void>((resolve, reject) => {
        server.close((closeError) => closeError ? reject(closeError) : resolve());
      }),
      database.close(),
    ]);
    throw error;
  }
}

start().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Startup failed: ${message}`);
  process.exitCode = 1;
});
