import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  MessageFlags,
  PermissionsBitField,
  SlashCommandBuilder,
} from "discord.js";
import { ProfileDatabase } from "../database";

export const SP_POINTS_SESSION_TIMEOUT_MS = 10 * 60 * 1000;

interface AwardSession {
  memberId: string;
  memberName: string;
  amount: number;
  reason: string;
  transactionId: string;
  expiresAt: number;
  awarding: boolean;
}

const sessions = new Map<string, AwardSession>();

export const spointsCommand = new SlashCommandBuilder()
  .setName("spoints")
  .setDescription("Manage member S Points.")
  .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("add")
      .setDescription("Award S Points to a member.")
      .addUserOption((option) =>
        option.setName("member").setDescription("The member receiving the points.").setRequired(true),
      )
      .addIntegerOption((option) =>
        option
          .setName("amount")
          .setDescription("The number of S Points to award.")
          .setMinValue(1)
          .setMaxValue(2_147_483_647)
          .setRequired(true),
      )
      .addStringOption((option) =>
        option
          .setName("reason")
          .setDescription("Why these S Points are being awarded.")
          .setMaxLength(1024)
          .setRequired(true),
      ),
  );

function isAdministrator(interaction: {
  memberPermissions: Readonly<PermissionsBitField> | null;
}): boolean {
  return Boolean(
    interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator),
  );
}

function ownerFromCustomId(customId: string): string | null {
  const parts = customId.split(":");
  return parts.length >= 3 ? parts[2] : null;
}

function getSession(userId: string): AwardSession | null {
  const session = sessions.get(userId);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(userId);
    return null;
  }
  return session;
}

function confirmationButtons(userId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`spoints:confirm:${userId}`)
      .setLabel("Confirm")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`spoints:cancel:${userId}`)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Secondary),
  );
}

export function validateManualAward(amount: number, reason: string): string {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error("Amount must be a positive integer.");
  }
  const trimmedReason = reason.trim();
  if (!trimmedReason) {
    throw new Error("Reason cannot be empty.");
  }
  if (trimmedReason.length > 1024) {
    throw new Error("Reason must be 1,024 characters or fewer.");
  }
  return trimmedReason;
}

async function reject(interaction: {
  reply: (options: { content: string; ephemeral: true }) => Promise<unknown>;
}): Promise<void> {
  await interaction.reply({
    content: "You are not authorised to award S Points.",
    ephemeral: true,
  });
}

export async function executeSPoints(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (!isAdministrator(interaction)) {
    await interaction.editReply("You are not authorised to award S Points.");
    return;
  }

  const member = interaction.options.getMember("member");
  const recipientUser = interaction.options.getUser("member");
  const amount = interaction.options.getInteger("amount");
  const reason = interaction.options.getString("reason");
  if (!member || !("id" in member) || amount === null || reason === null) {
    await interaction.editReply("A valid server member, amount, and reason are required.");
    return;
  }

  let trimmedReason: string;
  try {
    trimmedReason = validateManualAward(amount, reason);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "The award details are invalid.";
    await interaction.editReply(message);
    return;
  }

  const transactionId = interaction.id;
  sessions.set(interaction.user.id, {
    memberId: member.id,
    memberName: recipientUser?.displayName ?? member.id,
    amount,
    reason: trimmedReason,
    transactionId,
    expiresAt: Date.now() + SP_POINTS_SESSION_TIMEOUT_MS,
    awarding: false,
  });
  await interaction.editReply({
    content: [
      "**Confirm S Points award**",
      `Recipient: <@${member.id}>`,
      `Amount: ${amount}`,
      `Reason: ${trimmedReason}`,
    ].join("\n"),
    components: [confirmationButtons(interaction.user.id)],
  });
}

export async function handleSPointsButton(
  interaction: ButtonInteraction,
  database: ProfileDatabase,
): Promise<void> {
  const ownerId = ownerFromCustomId(interaction.customId);
  if (ownerId !== interaction.user.id || !isAdministrator(interaction)) {
    await reject(interaction);
    return;
  }
  const session = getSession(interaction.user.id);
  if (!session) {
    await interaction.reply({
      content: "This S Points award session has expired. Run `/spoints add` again.",
      ephemeral: true,
    });
    return;
  }
  if (interaction.customId.startsWith("spoints:cancel:")) {
    sessions.delete(interaction.user.id);
    await interaction.update({
      content: "S Points award cancelled.",
      components: [],
    });
    return;
  }
  if (session.awarding) {
    await interaction.reply({
      content: "This S Points award is already being processed.",
      ephemeral: true,
    });
    return;
  }

  session.awarding = true;
  try {
    const balance = await database.awardManualPoints(
      session.memberId,
      session.amount,
      interaction.user.id,
      session.reason,
      session.transactionId,
    );
    sessions.delete(interaction.user.id);
    await interaction.update({
      content: `Awarded ${session.amount} S Points to ${session.memberName}. Their updated balance is ${balance}.`,
      components: [],
    });
  } catch (error: unknown) {
    session.awarding = false;
    const message = error instanceof Error ? error.message : "The S Points award could not be completed.";
    await interaction.reply({ content: message, ephemeral: true });
  }
}

export function clearSPointsSessions(): void {
  sessions.clear();
}
