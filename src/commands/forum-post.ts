import {
  ChannelType,
  ChatInputCommandInteraction,
  PermissionsBitField,
  SlashCommandBuilder,
} from "discord.js";

export const forumPostCommand = new SlashCommandBuilder()
  .setName("forum-post")
  .setDescription("Create a post in a server forum channel.")
  .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
  .addChannelOption((option) =>
    option
      .setName("channel")
      .setDescription("The forum channel where the post will be created.")
      .addChannelTypes(ChannelType.GuildForum)
      .setRequired(true),
  )
  .addStringOption((option) =>
    option
      .setName("title")
      .setDescription("The title of the forum post.")
      .setMaxLength(100)
      .setRequired(true),
  )
  .addStringOption((option) =>
    option
      .setName("content")
      .setDescription("The post's opening message.")
      .setMaxLength(2000)
      .setRequired(true),
  );

export async function executeForumPost(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator)) {
    await interaction.reply({
      content: "Only administrators can create forum posts with this command.",
      ephemeral: true,
    });
    return;
  }

  const channel = interaction.options.getChannel("channel", true, [
    ChannelType.GuildForum,
  ]);
  const title = interaction.options.getString("title", true).trim();
  const content = interaction.options.getString("content", true).trim();

  if (!title) {
    await interaction.reply({
      content: "Forum post title cannot be empty.",
      ephemeral: true,
    });
    return;
  }
  if (!content) {
    await interaction.reply({
      content: "Forum post content cannot be empty.",
      ephemeral: true,
    });
    return;
  }
  if (channel.guildId !== interaction.guildId) {
    await interaction.reply({
      content: "Select a forum channel in this server.",
      ephemeral: true,
    });
    return;
  }

  try {
    await channel.threads.create({
      name: title,
      message: {
        content,
        allowedMentions: { parse: [] },
      },
    });
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Forum post command failed to create a post: ${detail}`);
    await interaction.reply({
      content: `Could not create the forum post: ${detail}`,
      ephemeral: true,
    });
    return;
  }

  await interaction.reply({ content: "Forum post created.", ephemeral: true });
}
