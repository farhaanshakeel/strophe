import {
  ChannelType,
  ChatInputCommandInteraction,
  GuildBasedChannel,
  PermissionsBitField,
  SlashCommandBuilder,
} from "discord.js";

export const messageCommand = new SlashCommandBuilder()
  .setName("message")
  .setDescription("Send a plain text message to a server channel.")
  .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
  .addStringOption((option) =>
    option
      .setName("content")
      .setDescription("The message text or forum post opening message.")
      .setMaxLength(2000)
      .setRequired(true),
  )
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("The channel where the message will be sent.")
      .setRequired(false),
  )
  .addStringOption((option) =>
    option
      .setName("channel_id")
      .setDescription("Use a channel ID instead of selecting a channel.")
      .setMaxLength(20)
      .setRequired(false),
  )
  .addStringOption((option) =>
    option
      .setName("title")
      .setDescription("Required when posting to a forum channel.")
      .setMaxLength(100)
      .setRequired(false),
  );

export async function executeMessage(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator)) {
    await interaction.reply({
      content: "Only administrators can send messages with this command.",
      ephemeral: true,
    });
    return;
  }

  const selectedChannel = interaction.options.getChannel("channel");
  const channelId = interaction.options.getString("channel_id")?.trim();
  const content = interaction.options.getString("content", true).trim();
  const title = interaction.options.getString("title")?.trim();

  if (!content) {
    await interaction.reply({
      content: "Message content cannot be empty.",
      ephemeral: true,
    });
    return;
  }
  if (selectedChannel && channelId) {
    await interaction.reply({
      content: "Select a channel or provide its ID, not both.",
      ephemeral: true,
    });
    return;
  }

  const targetChannelId = channelId ?? selectedChannel?.id ?? interaction.channelId;
  if (!targetChannelId) {
    await interaction.reply({
      content: "Could not determine the current channel. Provide a channel or its ID.",
      ephemeral: true,
    });
    return;
  }
  if (!interaction.guild || !interaction.guildId) {
    await interaction.reply({
      content: "This command can only be used in a server.",
      ephemeral: true,
    });
    return;
  }

  let channel: GuildBasedChannel | null;
  if (channelId) {
    if (!/^\d{17,20}$/.test(channelId)) {
      await interaction.reply({
        content: "Enter a valid Discord channel ID.",
        ephemeral: true,
      });
      return;
    }
  }

  try {
    channel = await interaction.guild.channels.fetch(targetChannelId);
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Message command could not fetch channel ${targetChannelId}: ${detail}`);
    await interaction.reply({
      content: `Could not find that channel: ${detail}`,
      ephemeral: true,
    });
    return;
  }
  if (!channel || channel.guildId !== interaction.guildId) {
    await interaction.reply({
      content: "Select a channel in this server.",
      ephemeral: true,
    });
    return;
  }
  if (channel.type === ChannelType.GuildForum) {
    if (!title) {
      await interaction.reply({
        content: "A title is required when creating a post in a forum channel.",
        ephemeral: true,
      });
      return;
    }
    try {
      await channel.threads.create({
        name: title,
        message: { content, allowedMentions: { parse: [] } },
      });
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error(`Message command could not create a forum post: ${detail}`);
      await interaction.reply({
        content: `Could not create the forum post: ${detail}`,
        ephemeral: true,
      });
      return;
    }

    await interaction.reply({ content: "Forum post created.", ephemeral: true });
    return;
  }
  if (title) {
    await interaction.reply({
      content: "The title option can only be used with a forum channel.",
      ephemeral: true,
    });
    return;
  }
  if (!channel.isTextBased() || !("send" in channel)) {
    await interaction.reply({
      content: "That channel cannot receive messages. Choose a text or forum channel.",
      ephemeral: true,
    });
    return;
  }

  try {
    await channel.send({ content });
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Message command could not send to channel ${targetChannelId}: ${detail}`);
    await interaction.reply({
      content: `Could not send the message: ${detail}`,
      ephemeral: true,
    });
    return;
  }

  await interaction.reply({ content: "Message sent.", ephemeral: true });
}
