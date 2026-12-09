import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  ChatInputCommandInteraction,
  EmbedBuilder,
  GuildTextBasedChannel,
  MessageFlags,
  PermissionsBitField,
  SlashCommandBuilder,
} from "discord.js";
import { randomUUID } from "node:crypto";
import {
  ButtonActionDefinition,
  ButtonActionType,
  ProfileDatabase,
} from "../database";
import { POLL_RESULTS_FIELD, validateImageUrl } from "./embed";

type ButtonDefinitionKind =
  | "style"
  | "link"
  | "poll_yes"
  | "poll_no"
  | "role"
  | "verify"
  | "reply"
  | "confirm"
  | "next_public"
  | "next_private";

interface ButtonDefinition {
  label: string;
  kind: ButtonDefinitionKind;
  style: ButtonStyle;
  value?: string;
  roleId?: string;
  nextMessages?: string[];
  actionId?: string;
}

const STYLE_BY_NAME: Record<string, ButtonStyle> = {
  primary: ButtonStyle.Primary,
  secondary: ButtonStyle.Secondary,
  success: ButtonStyle.Success,
  danger: ButtonStyle.Danger,
};

const RESTRICTED_ROLE_PERMISSIONS = [
  PermissionsBitField.Flags.Administrator,
  PermissionsBitField.Flags.ManageGuild,
  PermissionsBitField.Flags.ManageRoles,
  PermissionsBitField.Flags.ManageChannels,
  PermissionsBitField.Flags.ManageMessages,
  PermissionsBitField.Flags.ManageWebhooks,
  PermissionsBitField.Flags.ManageGuildExpressions,
  PermissionsBitField.Flags.ManageEvents,
  PermissionsBitField.Flags.KickMembers,
  PermissionsBitField.Flags.BanMembers,
  PermissionsBitField.Flags.ModerateMembers,
  PermissionsBitField.Flags.ManageNicknames,
  PermissionsBitField.Flags.ManageThreads,
  PermissionsBitField.Flags.ManageEmojisAndStickers,
  PermissionsBitField.Flags.MentionEveryone,
];

function getButtonStyle(value: string): ButtonStyle | undefined {
  return Object.prototype.hasOwnProperty.call(STYLE_BY_NAME, value)
    ? STYLE_BY_NAME[value]
    : undefined;
}

export const buttonCommand = new SlashCommandBuilder()
  .setName("button")
  .setDescription("Create and publish interactive server buttons.")
  .setDefaultMemberPermissions(PermissionsBitField.Flags.Administrator)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("create")
      .setDescription("Post a message with mixed button types.")
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("The channel where the button message will be posted.")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true),
      )
      .addStringOption((option) =>
        option
          .setName("message")
          .setDescription("The text above the buttons.")
          .setMaxLength(2000)
          .setRequired(true),
      )
      .addStringOption((option) =>
        option
          .setName("buttons")
          .setDescription("One per line: label | type | value. Use >> between next messages.")
          .setMaxLength(6000)
          .setRequired(true),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("guide")
      .setDescription("Show the button configuration formats."),
  );

function isAdministrator(interaction: {
  memberPermissions: Readonly<PermissionsBitField> | null;
}): boolean {
  return Boolean(
    interaction.memberPermissions?.has(PermissionsBitField.Flags.Administrator),
  );
}

function parseRoleId(value: string, lineNumber: number): string {
  const roleId = value.trim().replace(/^<@&(\d+)>$/, "$1");
  if (!/^\d{17,20}$/.test(roleId)) {
    throw new Error(`Button ${lineNumber} needs a role ID or role mention.`);
  }
  return roleId;
}

function parseNextMessages(value: string, lineNumber: number): string[] {
  const messages = value.split(">>").map((message) => message.trim());
  if (
    messages.length === 0 ||
    messages.length > 25 ||
    messages.some((message) => !message || message.length > 2000)
  ) {
    throw new Error(
      `Button ${lineNumber} needs 1 to 25 next messages, each 2,000 characters or fewer, separated by >>.`,
    );
  }
  return messages;
}

export function parseButtonDefinitions(value: string): ButtonDefinition[] {
  const lines = value.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length === 0 || lines.length > 25) {
    throw new Error("Add between 1 and 25 button definitions.");
  }

  const buttons = lines.map((line, index): ButtonDefinition => {
    const parts = line.split("|").map((part) => part.trim());
    const lineNumber = index + 1;
    const label = parts[0] ?? "";
    const type = (parts[1] ?? "").toLowerCase();
    if (!label || label.length > 80) {
      throw new Error(`Button ${lineNumber} label must be between 1 and 80 characters.`);
    }

    const directStyle = getButtonStyle(type);
    if (directStyle !== undefined) {
      if (parts.length !== 2) {
        throw new Error(`Button ${lineNumber} style format is: label | primary/secondary/success/danger.`);
      }
      return {
        label,
        kind: "style",
        style: directStyle,
        value: `You clicked ${label}.`,
        actionId: randomUUID(),
      };
    }

    if (type === "style") {
      const styleName = (parts[2] ?? "").toLowerCase();
      const style = getButtonStyle(styleName);
      if (parts.length !== 3 || style === undefined) {
        throw new Error(`Button ${lineNumber} style format is: label | style | primary/secondary/success/danger.`);
      }
      return {
        label,
        kind: "style",
        style,
        value: `You clicked ${label}.`,
        actionId: randomUUID(),
      };
    }

    if (type === "link") {
      if (parts.length !== 3) {
        throw new Error(`Button ${lineNumber} link format is: label | link | URL.`);
      }
      const url = validateImageUrl(parts[2] ?? "");
      if (!url) {
        throw new Error(`Button ${lineNumber} needs a URL.`);
      }
      return { label, kind: "link", style: ButtonStyle.Link, value: url };
    }

    if (type === "poll-yes" || type === "poll-no") {
      if (parts.length !== 2) {
        throw new Error(`Button ${lineNumber} poll format is: label | poll-yes or poll-no.`);
      }
      return {
        label,
        kind: type === "poll-yes" ? "poll_yes" : "poll_no",
        style: type === "poll-yes" ? ButtonStyle.Success : ButtonStyle.Danger,
      };
    }

    if (type === "confirm") {
      const confirmStyle = parts.length === 3
        ? getButtonStyle((parts[2] ?? "").toLowerCase())
        : ButtonStyle.Success;
      if (parts.length > 3 || confirmStyle === undefined) {
        throw new Error(`Button ${lineNumber} confirmation format is: label | confirm | style (optional).`);
      }
      return {
        label,
        kind: "confirm",
        style: confirmStyle,
        actionId: randomUUID(),
      };
    }

    const styleName = parts.length >= 4 ? (parts.at(-1) ?? "").toLowerCase() : "";
    const styleOverride = getButtonStyle(styleName);
    const hasStyleOverride = styleOverride !== undefined;
    const style = styleOverride ?? ButtonStyle.Primary;
    const valueParts = parts.slice(2, hasStyleOverride ? -1 : undefined);
    const actionValue = valueParts.join(" | ").trim();

    if (type === "role" || type === "verify") {
      if (!actionValue) {
        throw new Error(`Button ${lineNumber} role format is: label | role/verify | role ID | style (optional).`);
      }
      const roleId = parseRoleId(actionValue, lineNumber);
      return {
        label,
        kind: type,
        style,
        roleId,
        actionId: randomUUID(),
      };
    }

    if (type === "reply") {
      if (!actionValue || actionValue.length > 2000) {
        throw new Error(`Button ${lineNumber} reply text must be between 1 and 2,000 characters.`);
      }
      return {
        label,
        kind: "reply",
        style,
        value: actionValue,
        actionId: randomUUID(),
      };
    }

    if (type === "next-public" || type === "next-private") {
      if (!actionValue) {
        throw new Error(`Button ${lineNumber} next format is: label | next-public/next-private | message 1 >> message 2.`);
      }
      return {
        label,
        kind: type === "next-public" ? "next_public" : "next_private",
        style,
        nextMessages: parseNextMessages(actionValue, lineNumber),
        actionId: randomUUID(),
      };
    }

    throw new Error(
      `Button ${lineNumber} has an unknown type. See /button guide for supported types.`,
    );
  });

  const yesButtons = buttons.filter((button) => button.kind === "poll_yes");
  const noButtons = buttons.filter((button) => button.kind === "poll_no");
  if (
    (yesButtons.length !== 0 || noButtons.length !== 0) &&
    (yesButtons.length !== 1 || noButtons.length !== 1)
  ) {
    throw new Error("A poll needs exactly one poll-yes button and one poll-no button.");
  }

  return buttons;
}

function actionTypeForButton(kind: ButtonDefinitionKind): ButtonActionType | null {
  if (kind === "link" || kind === "poll_yes" || kind === "poll_no") {
    return null;
  }
  return kind;
}

function createButtonRows(
  buttons: readonly ButtonDefinition[],
  pollId?: string,
): ActionRowBuilder<ButtonBuilder>[] {
  const components = buttons.map((definition) => {
    const button = new ButtonBuilder().setLabel(definition.label);
    if (definition.kind === "link") {
      return button.setStyle(ButtonStyle.Link).setURL(definition.value!);
    }
    if (definition.kind === "poll_yes" || definition.kind === "poll_no") {
      const choice = definition.kind === "poll_yes" ? "yes" : "no";
      return button
        .setStyle(definition.style)
        .setCustomId(`embed-poll:${choice}:${pollId}`);
    }
    return button
      .setStyle(definition.style)
      .setCustomId(`button-action:${definition.actionId}`);
  });

  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let index = 0; index < components.length; index += 5) {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...components.slice(index, index + 5),
      ),
    );
  }
  return rows;
}

function createPollEmbed(yesLabel: string, noLabel: string): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .addFields({
      name: POLL_RESULTS_FIELD,
      value: `${yesLabel}: 0\n${noLabel}: 0`,
    });
}

async function showGuide(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.reply({
    embeds: [
      new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("Button guide")
        .setDescription(
          "Use `/button create` to post a message with interactive buttons. " +
            "Choose a channel, enter the message shown above the buttons, then define the buttons.",
        )
        .addFields(
          {
            name: "A button that reveals responses",
            value: [
              "In the `buttons` field, enter one button per line:",
              "`Continue | next-public | First response >> Second response`",
              "The first click posts **First response** publicly. The next click posts **Second response**. Each member progresses through the sequence independently.",
              "Use `next-private` instead of `next-public` to show the responses only to the member who clicked.",
            ].join("\n"),
          },
          {
            name: "Other button formats",
            value: [
              "`Read | primary` (also `secondary`, `success`, or `danger`; private acknowledgement)",
              "`Rules | link | https://example.com`",
              "`Vote yes | poll-yes` and `Vote no | poll-no` (use one pair)",
              "`Member | role | ROLE_ID` (assign a role)",
              "`I agree | verify | @Role` (put the rules in the message above; clicking confirms acceptance and assigns the role)",
              "`Details | reply | Private response`",
              "`Done | confirm`",
            ].join("\n"),
          },
          {
            name: "Tips and limits",
            value: [
              "Mix up to 25 button definitions, one per line. Buttons appear in groups of up to five.",
              "A response sequence can contain up to 25 messages, separated by `>>`.",
              "Role buttons need a role ID or mention and cannot grant administrative permissions.",
              "Optional button styles can follow role, reply, or sequence values, for example `| success`.",
            ].join("\n"),
          },
        ),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

async function validateDestination(
  interaction: ChatInputCommandInteraction,
  channel: GuildTextBasedChannel,
  buttons: readonly ButtonDefinition[],
): Promise<void> {
  if (!interaction.guild || !interaction.guildId || channel.guildId !== interaction.guildId) {
    throw new Error("Select a text channel in this server.");
  }

  const botMember = await interaction.guild.members.fetchMe();
  const permissions = channel.permissionsFor(botMember);
  const hasPoll = buttons.some((button) => button.kind === "poll_yes");
  const requiredPermissions = [
    PermissionsBitField.Flags.ViewChannel,
    PermissionsBitField.Flags.SendMessages,
    ...(hasPoll ? [PermissionsBitField.Flags.EmbedLinks] : []),
  ];
  if (!permissions?.has(requiredPermissions)) {
    throw new Error(
      hasPoll
        ? "I need View Channel, Send Messages, and Embed Links permissions there."
        : "I need View Channel and Send Messages permissions there.",
    );
  }

  const roleButtons = buttons.filter(
    (button) => button.kind === "role" || button.kind === "verify",
  );
  if (roleButtons.length === 0) {
    return;
  }

  if (
    !botMember.permissions.has(PermissionsBitField.Flags.ManageRoles) &&
    !botMember.permissions.has(PermissionsBitField.Flags.Administrator)
  ) {
    throw new Error("I need Manage Roles permission to publish role or verify buttons.");
  }

  for (const button of roleButtons) {
    const role = await interaction.guild.roles.fetch(button.roleId!);
    if (!role || role.id === interaction.guild.id) {
      throw new Error(`The role for "${button.label}" was not found or cannot be assigned.`);
    }
    if (RESTRICTED_ROLE_PERMISSIONS.some((permission) => role.permissions.has(permission))) {
      throw new Error(`The role for "${button.label}" cannot include administrative permissions.`);
    }
    if (role.position >= botMember.roles.highest.position) {
      throw new Error(
        `Move my highest role above "${role.name}" before publishing that button.`,
      );
    }
  }
}

function buildActionRecords(
  buttons: readonly ButtonDefinition[],
): ButtonActionDefinition[] {
  return buttons.flatMap((button) => {
    const actionType = actionTypeForButton(button.kind);
    if (!actionType) {
      return [];
    }
    return [{
      actionId: button.actionId!,
      actionType,
      ...(button.roleId ? { roleId: button.roleId } : {}),
      ...(button.value ? { responseText: button.value } : {}),
      ...(button.nextMessages ? { nextMessages: button.nextMessages } : {}),
    }];
  });
}

export async function executeButtons(
  interaction: ChatInputCommandInteraction,
  client: { user: { id: string } | null },
  database: ProfileDatabase,
): Promise<void> {
  if (!isAdministrator(interaction)) {
    await interaction.reply({
      content: "Only administrators can create button messages.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.options.getSubcommand() === "guide") {
    await showGuide(interaction);
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!interaction.guildId) {
    await interaction.editReply("This command can only be used in a server.");
    return;
  }

  let buttons: ButtonDefinition[];
  try {
    buttons = parseButtonDefinitions(interaction.options.getString("buttons", true));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "The button definitions are invalid.";
    await interaction.editReply(message);
    return;
  }

  const channel = interaction.options.getChannel("channel", true, [
    ChannelType.GuildText,
    ChannelType.GuildAnnouncement,
  ]);
  const content = interaction.options.getString("message", true).trim();
  if (!content) {
    await interaction.editReply("The message cannot be empty.");
    return;
  }
  if (!client.user) {
    await interaction.editReply("The bot is not ready to publish messages.");
    return;
  }

  let pollId: string | undefined;
  let actionRecords: ButtonActionDefinition[];
  try {
    await validateDestination(interaction, channel, buttons);
    const yesButton = buttons.find((button) => button.kind === "poll_yes");
    const noButton = buttons.find((button) => button.kind === "poll_no");
    if (yesButton && noButton) {
      pollId = randomUUID();
      yesButton.actionId = pollId;
      noButton.actionId = pollId;
    }
    actionRecords = buildActionRecords(buttons);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "The button message cannot be published.";
    await interaction.editReply(message);
    return;
  }

  const yesLabel = buttons.find((button) => button.kind === "poll_yes")?.label;
  const noLabel = buttons.find((button) => button.kind === "poll_no")?.label;
  let actionsCreated = false;
  let pollCreated = false;
  try {
    await database.createButtonActions(actionRecords);
    actionsCreated = actionRecords.length > 0;
    if (pollId && yesLabel && noLabel) {
      await database.createEmbedPoll(pollId, yesLabel, noLabel);
      pollCreated = true;
    }

    await channel.send({
      content,
      allowedMentions: { parse: [] },
      components: createButtonRows(buttons, pollId),
      ...(yesLabel && noLabel
        ? { embeds: [createPollEmbed(yesLabel, noLabel)] }
        : {}),
    });
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Button message publish failed: ${detail}`);
    try {
      if (pollCreated && pollId) {
        await database.deleteEmbedPoll(pollId);
      }
      if (actionsCreated) {
        await database.deleteButtonActions(actionRecords.map((action) => action.actionId));
      }
    } catch (cleanupError: unknown) {
      const detail = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
      console.error(`Button setup cleanup failed: ${detail}`);
    }
    const message = error instanceof Error ? error.message : "Discord could not publish the button message.";
    await interaction.editReply(`Could not publish the button message: ${message}`);
    return;
  }

  await interaction.editReply("Button message published. Use `/button guide` to see the available formats.");
}

export async function handleButtonAction(
  interaction: ButtonInteraction,
  database: ProfileDatabase,
): Promise<void> {
  const actionId = interaction.customId.slice("button-action:".length);
  const action = await database.getButtonAction(actionId);
  if (!action) {
    await interaction.reply({
      content: "This button action is no longer available.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (interaction.user.bot) {
    await interaction.reply({
      content: "Bots cannot use this button.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    if (action.actionType === "role" || action.actionType === "verify") {
      if (!interaction.guild || !action.roleId) {
        throw new Error("Role buttons can only be used inside their server.");
      }
      const role = await interaction.guild.roles.fetch(action.roleId);
      if (!role || role.id === interaction.guild.id) {
        throw new Error("The role configured for this button is no longer available.");
      }
      if (RESTRICTED_ROLE_PERMISSIONS.some((permission) => role.permissions.has(permission))) {
        throw new Error("The configured role now includes administrative permissions.");
      }
      const botMember = await interaction.guild.members.fetchMe();
      if (
        (!botMember.permissions.has(PermissionsBitField.Flags.ManageRoles) &&
          !botMember.permissions.has(PermissionsBitField.Flags.Administrator)) ||
        role.position >= botMember.roles.highest.position
      ) {
        throw new Error("The bot can no longer assign the configured role.");
      }
      const member = await interaction.guild.members.fetch(interaction.user.id);
      if (member.roles.cache.has(role.id)) {
        await interaction.editReply(
          action.actionType === "verify"
            ? "You have already accepted the rules and are verified."
            : `You already have the ${role.name} role.`,
        );
        return;
      }
      await member.roles.add(role, "Member used a server button");
      await interaction.editReply(
        action.actionType === "verify"
          ? `You accepted the rules and are verified with the ${role.name} role.`
          : `The ${role.name} role has been assigned to you.`,
      );
      return;
    }

    if (action.actionType === "next_public" || action.actionType === "next_private") {
      const message = await database.advanceButtonSequence(action.actionId, interaction.user.id);
      if (!message) {
        await interaction.editReply("There are no more responses in this sequence.");
        return;
      }
      if (action.actionType === "next_public") {
        const channel = interaction.channel;
        if (!channel || !("send" in channel) || typeof channel.send !== "function") {
          throw new Error("This button's channel cannot send public messages.");
        }
        await channel.send({
          content: message,
          allowedMentions: { parse: [] },
        });
        await interaction.editReply("The next response was posted publicly.");
      } else {
        await interaction.editReply(message);
      }
      return;
    }

    const response = action.actionType === "reply"
      ? action.responseText
      : action.actionType === "confirm"
        ? "Confirmed."
        : action.responseText;
    await interaction.editReply(response ?? "Button action completed.");
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Button action failed: ${detail}`);
    await interaction.editReply(
      "Could not complete this button action. Please ask an administrator to check the bot permissions and configuration.",
    );
  }
}
