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
  ProfileFieldValidationError,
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
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("interests")
          .setDescription("Writing interests, subjects, techniques, or forms.")
          .setMaxLength(1024)
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("genres")
          .setDescription("Preferred genres to write or read.")
          .setMaxLength(1024)
          .setRequired(false),
      ),
  );

function formatDate(value: string): string {
  return `<t:${Math.floor(new Date(value).getTime() / 1000)}:f>`;
}

function formatJoinedDate(userId: string, joinedAt: Date | null): string {
  if (userId === "1313508881351053372") {
    return "12 October 2026";
  }

  return joinedAt
    ? `<t:${Math.floor(joinedAt.getTime() / 1000)}:D>`
    : "Unavailable";
}

export function createProfileEmbed(
  profile: MemberProfile,
  displayName: string,
  joinedAt: Date | null,
  avatarUrl?: string,
  sPoints = 0,
): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle(`${displayName}'s profile`)
    .addFields(
      { name: "Display name", value: displayName },
      {
        name: "Joined server",
        value: formatJoinedDate(profile.userId, joinedAt),
        inline: true,
      },
      { name: "Last updated", value: formatDate(profile.updatedAt), inline: true },
      { name: "S Points", value: String(sPoints), inline: true },
      { name: "Contests won", value: String(profile.contestsWon), inline: true },
    );

  if (avatarUrl) {
    embed.setThumbnail(avatarUrl);
  }

  if (profile.about) {
    embed.addFields({ name: "About", value: profile.about });
  }
  if (profile.writingInterests) {
    embed.addFields({ name: "Writing interests", value: profile.writingInterests });
  }
  if (profile.preferredGenres) {
    embed.addFields({ name: "Preferred genres", value: profile.preferredGenres });
  }
  if (profile.favouriteWorks) {
    embed.addFields({ name: "Favourite works", value: profile.favouriteWorks });
  }

  return embed;
}

async function getGuildMember(
  interaction: ChatInputCommandInteraction,
  user: User,
): Promise<GuildMember | null> {
  if (!interaction.guild) {
    return null;
  }

  try {
    return await interaction.guild.members.fetch(user.id);
  } catch {
    return null;
  }
}

export async function getDisplayName(
  interaction: ChatInputCommandInteraction,
  user: User,
): Promise<string> {
  const member = await getGuildMember(interaction, user);
  return member?.displayName ?? user.displayName;
}

export async function executeProfile(
  interaction: ChatInputCommandInteraction,
  database: ProfileDatabase,
): Promise<void> {
  const subcommand = interaction.options.getSubcommand();
  await interaction.deferReply({ ephemeral: subcommand === "edit" });

  if (subcommand === "edit") {
    const profile = await database.getOrCreateProfile(interaction.user.id);
    let updatedProfile: MemberProfile;

    try {
      const about = interaction.options.getString("about");
      const interests = interaction.options.getString("interests");
      const genres = interaction.options.getString("genres");

      if (about !== null) {
        updatedProfile = await database.updateAbout(profile.userId, about);
      } else if (interests !== null) {
        updatedProfile = await database.updateWritingInterests(profile.userId, interests);
      } else if (genres !== null) {
        updatedProfile = await database.updatePreferredGenres(profile.userId, genres);
      } else {
        throw new Error("At least one profile field must be provided.");
      }
    } catch (error: unknown) {
      if (error instanceof ProfileFieldValidationError) {
        await interaction.editReply({ content: error.message });
        return;
      }

      throw error;
    }

    const member = await getGuildMember(interaction, interaction.user);
    await interaction.editReply({
        content: "Your profile was updated.",
        embeds: [
          createProfileEmbed(
            updatedProfile,
            member?.displayName ?? interaction.user.displayName,
            member?.joinedAt ?? null,
            member?.displayAvatarURL() ?? interaction.user.displayAvatarURL(),
            await database.getSPoints(updatedProfile.userId),
          ),
        ],
    });
    return;
  }

  const selectedUser = interaction.options.getUser("user") ?? interaction.user;
  const profile = await database.getOrCreateProfile(selectedUser.id);
  const member = await getGuildMember(interaction, selectedUser);
  const displayName = member?.displayName ?? selectedUser.displayName;
  const sPoints = await database.getSPoints(profile.userId);
  await interaction.editReply({
    embeds: [
      createProfileEmbed(
        profile,
        displayName,
        member?.joinedAt ?? null,
        member?.displayAvatarURL() ?? selectedUser.displayAvatarURL(),
        sPoints,
      ),
    ],
  });
}
