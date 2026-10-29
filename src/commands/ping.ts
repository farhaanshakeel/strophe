import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";

export const pingCommand = new SlashCommandBuilder()
  .setName("ping")
  .setDescription("Check whether Strophe is responding.");

export async function executePing(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  await interaction.reply("Pong!");
}
