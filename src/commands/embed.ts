import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  ModalBuilder,
  ModalSubmitInteraction,
  PermissionsBitField,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { randomUUID } from "node:crypto";
import { ProfileDatabase } from "../database";

export const EMBED_SESSION_TIMEOUT_MS = 15 * 60 * 1000;
export const POLL_RESULTS_FIELD = "Poll results";

export interface EmbedFieldDraft {
  name: string;
  value: string;
  inline: boolean;
}

interface LinkButtonDraft {
  label: string;
  url: string;
}

type PublishedButtons =
  | { type: "links"; links: LinkButtonDraft[] }
  | { type: "poll"; pollId: string; yesLabel: string; noLabel: string };

export interface EmbedDraft {
  title: string;
  description: string;
  colour: number;
  imageUrl?: string;
  thumbnailUrl?: string;
  url?: string;
  footer?: string;
  timestamp?: boolean;
  fields?: EmbedFieldDraft[];
  publishedButtons?: PublishedButtons;
  channelId?: string;
}

interface EmbedAuthor {
  name: string;
  iconURL: string;
}

interface EmbedSession {
  draft: EmbedDraft;
  author: EmbedAuthor;
  expiresAt: number;
  publishing: boolean;
}

const sessions = new Map<string, EmbedSession>();

export const embedCommand = new SlashCommandBuilder()
  .setName("embed")
  .setDescription("Create an embed for a server channel.")
  .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("create")
      .setDescription("Build and publish an embed.")
      .addStringOption((option) =>
        option
          .setName("embed-url")
          .setDescription("Optional URL opened when the embed title is clicked.")
          .setMaxLength(2000)
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("thumbnail-url")
          .setDescription("Optional small thumbnail image URL.")
          .setMaxLength(2000)
          .setRequired(false),
      )
      .addBooleanOption((option) =>
        option
          .setName("timestamp")
          .setDescription("Show the current timestamp.")
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("fields")
          .setDescription("One per line: name | value | inline (true/false, optional).")
          .setMaxLength(6000)
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("button-type")
          .setDescription("Buttons to include under the published embed.")
          .addChoices(
            { name: "No buttons", value: "none" },
            { name: "URL links", value: "links" },
            { name: "Yes/No poll", value: "poll" },
          )
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("links")
          .setDescription("For URL buttons, one per line: label | URL (maximum 5).")
          .setMaxLength(3000)
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("yes-label")
          .setDescription("Optional label for the poll's Yes button.")
          .setMaxLength(80)
          .setRequired(false),
      )
      .addStringOption((option) =>
        option
          .setName("no-label")
          .setDescription("Optional label for the poll's No button.")
          .setMaxLength(80)
          .setRequired(false),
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

function getSession(userId: string): EmbedSession | null {
  const session = sessions.get(userId);
  if (!session) {
    return null;
  }
  if (session.expiresAt <= Date.now()) {
    sessions.delete(userId);
    return null;
  }
  return session;
}

function modalInput(
  customId: string,
  label: string,
  style: TextInputStyle,
  value?: string,
  required = true,
): TextInputBuilder {
  const input = new TextInputBuilder()
    .setCustomId(customId)
    .setLabel(label)
    .setStyle(style)
    .setRequired(required);
  if (value !== undefined) {
    input.setValue(value);
  }
  return input;
}

function showEmbedForm(
  interaction: ChatInputCommandInteraction | import("discord.js").ButtonInteraction,
  draft?: EmbedDraft,
): Promise<unknown> {
  const modal = new ModalBuilder()
    .setCustomId(`embed:form:${interaction.user.id}`)
    .setTitle(draft ? "Edit embed" : "Create embed")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        modalInput("title", "Title", TextInputStyle.Short, draft?.title),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        modalInput("description", "Description", TextInputStyle.Paragraph, draft?.description),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        modalInput(
          "colour",
          "Hex colour, for example #5865F2",
          TextInputStyle.Short,
          draft ? `#${draft.colour.toString(16).padStart(6, "0")}` : "#5865F2",
        ),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        modalInput("image", "Image URL (optional)", TextInputStyle.Short, draft?.imageUrl, false),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        modalInput("footer", "Footer (optional)", TextInputStyle.Short, draft?.footer, false),
      ),
    );
  return interaction.showModal(modal);
}

export function parseColour(value: string): number | null {
  const normalized = value.trim().replace(/^#/, "");
  return /^[0-9a-f]{6}$/i.test(normalized) ? Number.parseInt(normalized, 16) : null;
}

export function validateImageUrl(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("unsupported protocol");
    }
    return url.toString();
  } catch {
    throw new Error("Image URL must be a valid HTTP or HTTPS URL.");
  }
}

export function parseEmbedFields(value: string): EmbedFieldDraft[] {
  const lines = value.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length > 25) {
    throw new Error("An embed can contain at most 25 fields.");
  }

  return lines.map((line, index) => {
    const parts = line.split("|").map((part) => part.trim());
    if (parts.length < 2 || parts.length > 3) {
      throw new Error(`Field ${index + 1} must use: name | value | inline (optional).`);
    }

    const [name, fieldValue, inlineText] = parts;
    if (!name || !fieldValue) {
      throw new Error(`Field ${index + 1} needs both a name and a value.`);
    }
    if (inlineText && inlineText.toLowerCase() !== "true" && inlineText.toLowerCase() !== "false") {
      throw new Error(`Field ${index + 1} inline option must be true or false.`);
    }

    return {
      name,
      value: fieldValue,
      inline: inlineText?.toLowerCase() === "true",
    };
  });
}

export function parseLinkButtons(value: string): LinkButtonDraft[] {
  const lines = value.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0 || lines.length > 5) {
    throw new Error("Add between 1 and 5 URL buttons.");
  }

  return lines.map((line, index) => {
    const separator = line.indexOf("|");
    if (separator < 0 || line.indexOf("|", separator + 1) >= 0) {
      throw new Error(`Link ${index + 1} must use: label | URL.`);
    }
    const label = line.slice(0, separator).trim();
    const url = line.slice(separator + 1).trim();
    if (!label || label.length > 80) {
      throw new Error(`Link ${index + 1} label must be between 1 and 80 characters.`);
    }
    const validatedUrl = validateImageUrl(url);
    if (!validatedUrl) {
      throw new Error(`Link ${index + 1} needs a URL.`);
    }
    return { label, url: validatedUrl };
  });
}

export function validateDraft(draft: EmbedDraft, author?: EmbedAuthor): void {
  if (!draft.title.trim()) throw new Error("Title cannot be empty.");
  if (draft.title.length > 256) throw new Error("Title must be 256 characters or fewer.");
  if (!draft.description.trim()) throw new Error("Description cannot be empty.");
  if (draft.description.length > 4096) {
    throw new Error("Description must be 4,096 characters or fewer.");
  }
  if (draft.footer && draft.footer.length > 2048) {
    throw new Error("Footer must be 2,048 characters or fewer.");
  }
  if (draft.imageUrl) validateImageUrl(draft.imageUrl);
  if (draft.thumbnailUrl) validateImageUrl(draft.thumbnailUrl);
  if (draft.url) validateImageUrl(draft.url);

  const fields = draft.fields ?? [];
  const pollFieldCount = draft.publishedButtons?.type === "poll" ? 1 : 0;
  if (fields.length + pollFieldCount > 25) {
    throw new Error("An embed can contain at most 25 fields, including poll results.");
  }
  if (
    pollFieldCount > 0 &&
    fields.some((field) => field.name === POLL_RESULTS_FIELD)
  ) {
    throw new Error(`"${POLL_RESULTS_FIELD}" is reserved for poll totals.`);
  }
  for (const field of fields) {
    if (!field.name.trim() || field.name.length > 256) {
      throw new Error("Field names must be between 1 and 256 characters.");
    }
    if (!field.value.trim() || field.value.length > 1024) {
      throw new Error("Field values must be between 1 and 1,024 characters.");
    }
  }
  if (
    draft.publishedButtons?.type === "poll" &&
    (!draft.publishedButtons.yesLabel.trim() ||
      !draft.publishedButtons.noLabel.trim() ||
      draft.publishedButtons.yesLabel.length > 80 ||
      draft.publishedButtons.noLabel.length > 80)
  ) {
    throw new Error("Poll button labels must be between 1 and 80 characters.");
  }
  if (
    draft.publishedButtons?.type === "links" &&
    (draft.publishedButtons.links.length === 0 || draft.publishedButtons.links.length > 5)
  ) {
    throw new Error("An embed can have between 1 and 5 URL buttons.");
  }
  if (draft.publishedButtons?.type === "links") {
    for (const [index, link] of draft.publishedButtons.links.entries()) {
      if (!link.label.trim() || link.label.length > 80) {
        throw new Error(`Link ${index + 1} label must be between 1 and 80 characters.`);
      }
      if (!validateImageUrl(link.url)) {
        throw new Error(`Link ${index + 1} needs a URL.`);
      }
    }
  }

  const fieldCharacters = fields.reduce(
    (total, field) => total + field.name.length + field.value.length,
    0,
  );
  const pollCharacters = draft.publishedButtons?.type === "poll"
    ? POLL_RESULTS_FIELD.length +
      draft.publishedButtons.yesLabel.length +
      draft.publishedButtons.noLabel.length +
      4
    : 0;
  const totalCharacters =
    draft.title.length +
    draft.description.length +
    (draft.footer?.length ?? 0) +
    (author?.name.length ?? 0) +
    fieldCharacters +
    pollCharacters;
  if (totalCharacters > 6000) {
    throw new Error("The combined embed text must be 6,000 characters or fewer.");
  }
}

export function buildEmbed(
  draft: EmbedDraft,
  author?: EmbedAuthor,
  pollCounts: { yes: number; no: number } = { yes: 0, no: 0 },
): EmbedBuilder {
  validateDraft(draft, author);
  const embed = new EmbedBuilder()
    .setTitle(draft.title)
    .setDescription(draft.description)
    .setColor(draft.colour);
  if (author) embed.setAuthor(author);
  if (draft.url) embed.setURL(draft.url);
  if (draft.imageUrl) embed.setImage(draft.imageUrl);
  if (draft.thumbnailUrl) embed.setThumbnail(draft.thumbnailUrl);
  if (draft.footer) embed.setFooter({ text: draft.footer });
  if (draft.timestamp) embed.setTimestamp();
  if (draft.fields?.length) embed.addFields(draft.fields);
  if (draft.publishedButtons?.type === "poll") {
    embed.addFields({
      name: POLL_RESULTS_FIELD,
      value: `${draft.publishedButtons.yesLabel}: ${pollCounts.yes}\n${draft.publishedButtons.noLabel}: ${pollCounts.no}`,
    });
  }
  return embed;
}

function previewComponents(userId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`embed:publish:${userId}`).setLabel("Publish").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`embed:edit:${userId}`).setLabel("Edit").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`embed:cancel:${userId}`).setLabel("Cancel").setStyle(ButtonStyle.Danger),
  );
}

function publishedButtonComponents(
  buttons: PublishedButtons | undefined,
): ActionRowBuilder<ButtonBuilder>[] {
  if (buttons?.type === "links") {
    return [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...buttons.links.map((link) =>
          new ButtonBuilder()
            .setLabel(link.label)
            .setStyle(ButtonStyle.Link)
            .setURL(link.url),
        ),
      ),
    ];
  }
  if (buttons?.type === "poll") {
    return [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`embed-poll:yes:${buttons.pollId}`)
          .setLabel(buttons.yesLabel)
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`embed-poll:no:${buttons.pollId}`)
          .setLabel(buttons.noLabel)
          .setStyle(ButtonStyle.Danger),
      ),
    ];
  }
  return [];
}

function destinationComponent(userId: string): ActionRowBuilder<ChannelSelectMenuBuilder> {
  return new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
    new ChannelSelectMenuBuilder()
      .setCustomId(`embed:destination:${userId}`)
      .setPlaceholder("Select a destination channel")
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      .setMinValues(1)
      .setMaxValues(1),
  );
}

function publishedButtonSummary(draft: EmbedDraft): string {
  if (draft.publishedButtons?.type === "poll") return "Yes/No poll";
  if (draft.publishedButtons?.type === "links") {
    return `${draft.publishedButtons.links.length} URL button${draft.publishedButtons.links.length === 1 ? "" : "s"}`;
  }
  return "none";
}

async function reject(interaction: { reply: (options: { content: string; ephemeral: true }) => Promise<unknown> }): Promise<void> {
  await interaction.reply({ content: "You are not authorised to use this embed builder.", ephemeral: true });
}

export async function executeEmbed(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (!isAdministrator(interaction)) {
    await reject(interaction);
    return;
  }

  try {
    const url = validateImageUrl(interaction.options.getString("embed-url") ?? "");
    const thumbnailUrl = validateImageUrl(
      interaction.options.getString("thumbnail-url") ?? "",
    );
    const fields = parseEmbedFields(interaction.options.getString("fields") ?? "");
    const timestamp = interaction.options.getBoolean("timestamp") ?? false;
    const buttonType = interaction.options.getString("button-type") ?? "none";
    const links = interaction.options.getString("links");
    const yesLabel = interaction.options.getString("yes-label");
    const noLabel = interaction.options.getString("no-label");
    let publishedButtons: PublishedButtons | undefined;

    if (buttonType === "links") {
      if (yesLabel !== null || noLabel !== null) {
        throw new Error("Poll labels can only be used with Yes/No poll buttons.");
      }
      publishedButtons = {
        type: "links",
        links: parseLinkButtons(links ?? ""),
      };
    } else if (buttonType === "poll") {
      if (links !== null) {
        throw new Error("URL links can only be used with URL button type.");
      }
      publishedButtons = {
        type: "poll",
        pollId: randomUUID(),
        yesLabel: yesLabel?.trim() || "Yes",
        noLabel: noLabel?.trim() || "No",
      };
    } else if (buttonType === "none") {
      if (links !== null || yesLabel !== null || noLabel !== null) {
        throw new Error("Choose a button type before configuring its buttons.");
      }
    } else {
      throw new Error("Choose no buttons, URL links, or a Yes/No poll.");
    }

    const draft: EmbedDraft = {
      title: "",
      description: "",
      colour: 0x5865f2,
      url,
      thumbnailUrl,
      timestamp,
      fields,
      publishedButtons,
    };
    sessions.set(interaction.user.id, {
      draft,
      author: {
        name: interaction.user.displayName,
        iconURL: interaction.user.displayAvatarURL(),
      },
      expiresAt: Date.now() + EMBED_SESSION_TIMEOUT_MS,
      publishing: false,
    });
    await showEmbedForm(interaction);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "The embed options were invalid.";
    await interaction.reply({ content: message, ephemeral: true });
  }
}

export async function handleEmbedModal(
  interaction: ModalSubmitInteraction,
): Promise<void> {
  const ownerId = ownerFromCustomId(interaction.customId);
  if (ownerId !== interaction.user.id || !isAdministrator(interaction)) {
    await reject(interaction);
    return;
  }
  const session = getSession(interaction.user.id);
  if (!session) {
    await interaction.reply({ content: "This embed session has expired. Start `/embed create` again.", ephemeral: true });
    return;
  }

  try {
    const title = interaction.fields.getTextInputValue("title");
    const description = interaction.fields.getTextInputValue("description");
    const colour = parseColour(interaction.fields.getTextInputValue("colour"));
    if (colour === null) throw new Error("Colour must be a six-digit hexadecimal value, such as #5865F2.");
    session.draft = {
      ...session.draft,
      title: title.trim(),
      description: description.trim(),
      colour,
      imageUrl: validateImageUrl(interaction.fields.getTextInputValue("image")),
      footer: interaction.fields.getTextInputValue("footer").trim() || undefined,
    };
    validateDraft(session.draft);
    await interaction.reply({
      content: "Select the channel where this embed should be published.",
      components: [destinationComponent(interaction.user.id)],
      ephemeral: true,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "The embed input was invalid.";
    await interaction.reply({ content: message, ephemeral: true });
  }
}

export async function handleEmbedChannelSelect(
  interaction: import("discord.js").ChannelSelectMenuInteraction,
): Promise<void> {
  const ownerId = ownerFromCustomId(interaction.customId);
  if (ownerId !== interaction.user.id || !isAdministrator(interaction)) {
    await reject(interaction);
    return;
  }
  const session = getSession(interaction.user.id);
  if (!session) {
    await interaction.reply({ content: "This embed session has expired. Start `/embed create` again.", ephemeral: true });
    return;
  }
  session.draft.channelId = interaction.values[0];
  await interaction.update({
    content: `Review this private preview. Published buttons: ${publishedButtonSummary(session.draft)}. Publishing requires explicit confirmation.`,
    embeds: [buildEmbed(session.draft, session.author)],
    components: [previewComponents(interaction.user.id)],
  });
}

export async function handleEmbedButton(
  interaction: import("discord.js").ButtonInteraction,
  client: Client,
  database: ProfileDatabase,
): Promise<void> {
  const ownerId = ownerFromCustomId(interaction.customId);
  if (ownerId !== interaction.user.id || !isAdministrator(interaction)) {
    await reject(interaction);
    return;
  }
  const session = getSession(interaction.user.id);
  if (!session) {
    await interaction.reply({ content: "This embed session has expired. Start `/embed create` again.", ephemeral: true });
    return;
  }
  if (interaction.customId.startsWith("embed:cancel:")) {
    sessions.delete(interaction.user.id);
    await interaction.update({ content: "Embed creation cancelled.", embeds: [], components: [] });
    return;
  }
  if (interaction.customId.startsWith("embed:edit:")) {
    await showEmbedForm(interaction, session.draft);
    return;
  }
  if (session.publishing) {
    await interaction.reply({ content: "This embed is already being published.", ephemeral: true });
    return;
  }
  session.publishing = true;
  try {
    if (!session.draft.channelId) throw new Error("Select a destination channel before publishing.");
    const channel = await client.channels.fetch(session.draft.channelId);
    if (!channel || !channel.isTextBased() || !("send" in channel)) {
      throw new Error("The selected destination channel is unavailable.");
    }
    const me = interaction.guild && client.user
      ? await interaction.guild.members.fetch(client.user?.id)
      : null;
    const permissions = me && "permissionsFor" in channel ? channel.permissionsFor(me) : null;
    if (!permissions?.has([
      PermissionsBitField.Flags.ViewChannel,
      PermissionsBitField.Flags.SendMessages,
      PermissionsBitField.Flags.EmbedLinks,
    ])) {
      throw new Error("I need View Channel, Send Messages, and Embed Links permissions there.");
    }
    const buttons = publishedButtonComponents(session.draft.publishedButtons);
    const poll = session.draft.publishedButtons?.type === "poll"
      ? session.draft.publishedButtons
      : null;
    if (poll) {
      await database.createEmbedPoll(poll.pollId, poll.yesLabel, poll.noLabel);
    }

    try {
      await channel.send({
        embeds: [buildEmbed(session.draft, session.author)],
        ...(buttons.length > 0 ? { components: buttons } : {}),
      });
    } catch (error: unknown) {
      if (poll) {
        await database.deleteEmbedPoll(poll.pollId);
      }
      throw error;
    }
    sessions.delete(interaction.user.id);
    await interaction.update({ content: "Embed published successfully.", embeds: [], components: [] });
  } catch (error: unknown) {
    session.publishing = false;
    const message = error instanceof Error ? error.message : "Discord could not publish the embed.";
    console.error(`Embed publish failed: ${message}`);
    await interaction.reply({ content: message, ephemeral: true });
  }
}

export async function handleEmbedPollButton(
  interaction: import("discord.js").ButtonInteraction,
  database: ProfileDatabase,
): Promise<void> {
  const [, choice, pollId] = interaction.customId.split(":");
  if ((choice !== "yes" && choice !== "no") || !pollId) {
    await interaction.reply({
      content: "This poll button is invalid.",
      ephemeral: true,
    });
    return;
  }
  if (interaction.user.bot) {
    await interaction.reply({
      content: "Bots cannot vote in polls.",
      ephemeral: true,
    });
    return;
  }

  const sourceEmbed = interaction.message.embeds[0];
  if (!sourceEmbed || !sourceEmbed.fields.some((field) => field.name === POLL_RESULTS_FIELD)) {
    await interaction.reply({
      content: "This poll is missing its results field.",
      ephemeral: true,
    });
    return;
  }

  await interaction.deferUpdate();
  let result: Awaited<ReturnType<ProfileDatabase["recordEmbedPollVote"]>>;
  try {
    result = await database.recordEmbedPollVote(
      pollId,
      interaction.user.id,
      choice,
    );
    const fields = [...sourceEmbed.fields];
    const resultIndex = fields.findIndex((field) => field.name === POLL_RESULTS_FIELD);
    fields[resultIndex] = {
      name: POLL_RESULTS_FIELD,
      value: `${result.yesLabel}: ${result.yes}\n${result.noLabel}: ${result.no}`,
    };
    await interaction.message.edit({
      embeds: [EmbedBuilder.from(sourceEmbed).setFields(fields)],
    });
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : "The poll could not be updated.";
    console.error(`Poll vote failed: ${detail}`);
    await interaction.followUp({
      content: `Could not update the poll: ${detail}`,
      ephemeral: true,
    });
    return;
  }
  if (!result.changed) {
    await interaction.followUp({
      content: `Your ${result.previousChoice} vote is already counted.`,
      ephemeral: true,
    });
    return;
  }
  await interaction.followUp({
    content: `Your ${choice} vote was recorded.`,
    ephemeral: true,
  });
}

export function clearEmbedSessions(): void {
  sessions.clear();
}
