import {
  ChatInputCommandInteraction,
  PermissionsBitField,
  SlashCommandBuilder,
} from "discord.js";
import {
  MAX_CONTESTS_WON,
  ProfileDatabase,
} from "../database";

export const contestsCommand = new SlashCommandBuilder()
  .setName("contests")
  .setDescription("Manage member contest wins.")
  .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("add")
      .setDescription("Add contest wins to a member.")
      .addUserOption((option) =>
        option
          .setName("member")
          .setDescription("The member receiving the contest wins.")
          .setRequired(true),
      )
      .addIntegerOption((option) =>
        option
          .setName("amount")
          .setDescription("The number of contest wins to add.")
          .setMinValue(1)
          .setMaxValue(MAX_CONTESTS_WON)
          .setRequired(true),
      ),
  );

export async function executeContests(
  interaction: ChatInputCommandInteraction,
  database: ProfileDatabase,
): Promise<void> {
  if (!interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator)) {
    await interaction.reply({
      content: "Only administrators can add contest wins.",
      ephemeral: true,
    });
    return;
  }

  const member = interaction.options.getMember("member");
  const amount = interaction.options.getInteger("amount");
  if (!member || !("id" in member) || amount === null) {
    await interaction.reply({
      content: "A valid server member and contest-win amount are required.",
      ephemeral: true,
    });
    return;
  }

  try {
    const profile = await database.getOrCreateProfile(member.id);
    const updatedProfile = await database.addContestsWon(profile.userId, amount);
    await interaction.reply({
      content: `Added ${amount} contest win${amount === 1 ? "" : "s"} to <@${member.id}>. Their total is now ${updatedProfile.contestsWon}.`,
      ephemeral: true,
    });
  } catch (error: unknown) {
    const message = error instanceof Error
      ? error.message
      : "The contest wins could not be added.";
    console.error(`Contest wins command failed: ${message}`);
    await interaction.reply({ content: message, ephemeral: true });
  }
}
