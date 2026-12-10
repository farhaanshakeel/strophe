import {
  ChatInputCommandInteraction,
  MessageFlags,
} from "discord.js";

type EditReplyOptions = Parameters<ChatInputCommandInteraction["editReply"]>[0];

function isEphemeralCommand(interaction: ChatInputCommandInteraction): boolean {
  if (interaction.commandName === "ping") {
    return false;
  }
  if (interaction.commandName === "profile") {
    return interaction.options.getSubcommand() === "edit";
  }

  return true;
}

function toEditReplyOptions(payload: unknown): EditReplyOptions {
  if (typeof payload === "string") {
    return payload;
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    throw new TypeError("Slash command reply payload must be a string or an object.");
  }

  const options = { ...(payload as Record<string, unknown>) };
  delete options.ephemeral;
  delete options.flags;
  return options as EditReplyOptions;
}

export async function deferSlashCommand(
  interaction: ChatInputCommandInteraction,
): Promise<ChatInputCommandInteraction> {
  const ephemeral = isEphemeralCommand(interaction);
  console.log(`Deferring /${interaction.commandName} (ephemeral: ${ephemeral})`);
  await interaction.deferReply(
    ephemeral ? { flags: MessageFlags.Ephemeral } : {},
  );
  console.log(`Deferred /${interaction.commandName} (ephemeral: ${ephemeral})`);

  return new Proxy(interaction, {
    get(target, property) {
      if (property === "reply") {
        return (payload: unknown) => target.editReply(toEditReplyOptions(payload));
      }
      if (property === "deferReply") {
        return async () => undefined;
      }

      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
