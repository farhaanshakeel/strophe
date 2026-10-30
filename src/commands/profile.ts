import {
  ChatInputCommandInteraction,
  EmbedBuilder,
  GuildMember,
  SlashCommandBuilder,
  User,
} from "discord.js";
import {
  AboutValidationError,
  MemberProfile,
  ProfileDatabase,
} from "../database";

export const profileCommand = new SlashCommandBuilder()
  .setName("profile")
  .setDescription("View or edit a member profile.")
  .addSubcommand((subcommand) =>
    subcommand
      .setName("view")
      .setDescription("View a member profile.")
      .addUserOption((option) =>
        option
          .setName("user")
          .setDescription("The member whose profile to view.")
          .setRequired(false),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("edit")
      .setDescription("Edit your profile.")
      .addStringOption((option) =>
        option
          .setName("about")
          .setDescription("A short description about you.")
          .setMaxLength(1024)
          .setRequired(true),
      ),
  );

function formatDate(value: string): string {
  return `<t:${Math.floor(new Date(value).getTime() / 1000)}:f>`;
}

function createProfileEmbed(profile: MemberProfile, displayName: string): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`${displayName}'s profile`)
    .addFields(
      { name: "Created", value: formatDate(profile.createdAt), inline: true },
      { name: "Last updated", value: formatDate(profile.updatedAt), inline: true },
    );

  if (profile.about) {
    embed.addFields({ name: "About", value: profile.about });
  }

  return embed;
}

export async function getDisplayName(
  interaction: ChatInputCommandInteraction,
  user: User,
): Promise<string> {
  if (!interaction.guild) {
    return user.displayName;
  }

  try {
    const member = await interaction.guild.members.fetch(user.id);
    return member?.displayName ?? user.displayName;
  } catch {
    return user.displayName;
  }
}

export async function executeProfile(
  interaction: ChatInputCommandInteraction,
  database: ProfileDatabase,
): Promise<void> {
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "edit") {
    const about = interaction.options.getString("about", true);
    const profile = database.getOrCreateProfile(interaction.user.id);
    let updatedProfile: MemberProfile;

    try {
      updatedProfile = database.updateAbout(profile.userId, about);
    } catch (error: unknown) {
      if (error instanceof AboutValidationError) {
        await interaction.reply({ content: error.message, ephemeral: true });
        return;
      }

      throw error;
    }

    await interaction.reply({
      content: "Your profile was updated.",
      embeds: [createProfileEmbed(updatedProfile, interaction.user.displayName)],
    });
    return;
  }

  const selectedUser = interaction.options.getUser("user") ?? interaction.user;
  const profile = database.getOrCreateProfile(selectedUser.id);
  const displayName = await getDisplayName(interaction, selectedUser);
  await interaction.reply({ embeds: [createProfileEmbed(profile, displayName)] });
}
