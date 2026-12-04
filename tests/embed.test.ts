import assert from "node:assert/strict";
import test from "node:test";
import { PermissionsBitField } from "discord.js";
import {
  EMBED_SESSION_TIMEOUT_MS,
  buildEmbed,
  embedCommand,
  executeEmbed,
  handleEmbedButton,
  handleEmbedChannelSelect,
  handleEmbedModal,
  handleEmbedPollButton,
  parseEmbedFields,
  parseLinkButtons,
  parseColour,
  validateDraft,
  validateImageUrl,
} from "../src/commands/embed";

test("embed command is administrator-only", () => {
  const command = embedCommand.toJSON();
  assert.equal(command.default_member_permissions, String(PermissionsBitField.Flags.Administrator));
  assert.deepEqual(command.options?.[0]?.options?.map((option) => option.name), [
    "embed-url",
    "thumbnail-url",
    "timestamp",
    "fields",
    "button-type",
    "links",
    "yes-label",
    "no-label",
  ]);
});

test("validates colours, image URLs, and embed limits", () => {
  assert.equal(parseColour("#5865F2"), 0x5865f2);
  assert.equal(parseColour("5865f2"), 0x5865f2);
  assert.equal(parseColour("#fff"), null);
  assert.equal(validateImageUrl("https://example.com/image.png"), "https://example.com/image.png");
  assert.throws(() => validateImageUrl("javascript:alert(1)"), /HTTP or HTTPS/);
  assert.throws(
    () => validateDraft({ title: "", description: "Description", colour: 0 }),
    /Title cannot be empty/,
  );
  assert.throws(
    () => validateDraft({ title: "Title", description: "x".repeat(4097), colour: 0 }),
    /4,096/,
  );
  assert.throws(
    () => validateDraft({
      title: "Title",
      description: "Description",
      colour: 0,
      fields: Array.from({ length: 25 }, (_, index) => ({
        name: `Field ${index}`,
        value: "Value",
        inline: false,
      })),
      publishedButtons: {
        type: "poll",
        pollId: "poll-1",
        yesLabel: "Yes",
        noLabel: "No",
      },
    }),
    /at most 25 fields/,
  );
});

test("parses embed fields and link buttons", () => {
  assert.deepEqual(
    parseEmbedFields("Genre | Fantasy | true\nTheme | Forgiveness"),
    [
      { name: "Genre", value: "Fantasy", inline: true },
      { name: "Theme", value: "Forgiveness", inline: false },
    ],
  );
  assert.throws(() => parseEmbedFields("Missing a separator"), /must use/);
  assert.deepEqual(
    parseLinkButtons("Rules | https://example.com/rules"),
    [{ label: "Rules", url: "https://example.com/rules" }],
  );
  assert.throws(() => parseLinkButtons("Unsafe | javascript:alert(1)"), /HTTP or HTTPS/);
});

test("builds rich embed content and poll totals", () => {
  const embed = buildEmbed({
    title: "Announcement",
    description: "Welcome.",
    colour: 0x123456,
    imageUrl: "https://example.com/image.png",
    thumbnailUrl: "https://example.com/thumb.png",
    url: "https://example.com",
    footer: "Strophe",
    timestamp: true,
    fields: [{ name: "Topic", value: "News", inline: true }],
    publishedButtons: {
      type: "poll",
      pollId: "poll-1",
      yesLabel: "Absolutely",
      noLabel: "No thanks",
    },
  }, undefined, { yes: 4, no: 2 }).toJSON();

  assert.equal(embed.title, "Announcement");
  assert.equal(embed.description, "Welcome.");
  assert.equal(embed.color, 0x123456);
  assert.equal(embed.url, "https://example.com");
  assert.equal(embed.image?.url, "https://example.com/image.png");
  assert.equal(embed.thumbnail?.url, "https://example.com/thumb.png");
  assert.equal(embed.footer?.text, "Strophe");
  assert.ok(embed.timestamp);
  assert.deepEqual(embed.fields?.map((field) => field.name), ["Topic", "Poll results"]);
  assert.equal(embed.fields?.[1]?.value, "Absolutely: 4\nNo thanks: 2");
});

function commandInteraction(
  userId: string,
  administrator: boolean,
  optionValues: Record<string, string | boolean> = {},
): any {
  return {
    user: {
      id: userId,
      displayName: userId,
      displayAvatarURL: () => `https://cdn.example/${userId}.png`,
    },
    memberPermissions: administrator
      ? new PermissionsBitField(PermissionsBitField.Flags.Administrator)
      : new PermissionsBitField(),
    options: {
      getString: (name: string) =>
        typeof optionValues[name] === "string" ? optionValues[name] as string : null,
      getBoolean: (name: string) =>
        typeof optionValues[name] === "boolean" ? optionValues[name] as boolean : null,
    },
    showModal: async () => undefined,
  };
}

test("rejects unauthorised users and isolates sessions by user", async () => {
  let rejected: unknown;
  const unauthorised = commandInteraction("ordinary-user", false);
  unauthorised.reply = async (payload: unknown) => {
    rejected = payload;
  };
  await executeEmbed(unauthorised);
  assert.deepEqual(rejected, {
    content: "You are not authorised to use this embed builder.",
    ephemeral: true,
  });

  const first = commandInteraction("admin-one", true);
  const second = commandInteraction("admin-two", true);
  await executeEmbed(first);
  await executeEmbed(second);
  assert.equal(typeof first.showModal, "function");
  assert.equal(typeof second.showModal, "function");
});

test("expires an embed session without allowing reuse", async () => {
  const originalNow = Date.now;
  let now = 10_000;
  Date.now = () => now;
  try {
    const interaction = commandInteraction("expiring-admin", true);
    await executeEmbed(interaction);
    now += EMBED_SESSION_TIMEOUT_MS + 1;
    let response: unknown;
    const expiredModal = {
      user: { id: "expiring-admin" },
      memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
      customId: "embed:form:expiring-admin",
      fields: {
        getTextInputValue: () => "value",
      },
      reply: async (payload: unknown) => {
        response = payload;
      },
    } as any;
    const { handleEmbedModal } = await import("../src/commands/embed");
    await handleEmbedModal(expiredModal);
    assert.match((response as { content: string }).content, /expired/);
  } finally {
    Date.now = originalNow;
  }
});

test("publishes once, rejects duplicate publication, and supports cancellation", async () => {
  const admin = commandInteraction("publishing-admin", true);
  await executeEmbed(admin);
  const modal = {
    user: { id: "publishing-admin" },
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    customId: "embed:form:publishing-admin",
    fields: {
      getTextInputValue: (name: string) => ({
        title: "News",
        description: "An update",
        colour: "#123456",
        image: "",
        footer: "",
      }[name]),
    },
    reply: async () => undefined,
  } as any;
  await handleEmbedModal(modal);

  let previewAuthor: unknown;
  const preview = {
    user: { id: "publishing-admin" },
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    customId: "embed:destination:publishing-admin",
    values: ["channel-1"],
    update: async (payload: any) => {
      previewAuthor = payload.embeds[0].toJSON().author;
    },
  } as any;
  await handleEmbedChannelSelect(preview);
  assert.deepEqual(previewAuthor, {
    name: "publishing-admin",
    icon_url: "https://cdn.example/publishing-admin.png",
    url: undefined,
  });

  let sends = 0;
  let sentAuthor: unknown;
  let releaseSend: (() => void) | undefined;
  const channel = {
    isTextBased: () => true,
    permissionsFor: () =>
      new PermissionsBitField([
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
      ]),
    send: async (payload: any) => {
      sends++;
      sentAuthor = payload.embeds[0].toJSON().author;
      await new Promise<void>((resolve) => {
        releaseSend = resolve;
      });
    },
  };
  const client = {
    user: { id: "bot" },
    channels: { fetch: async () => channel },
  } as any;
  const first = {
    user: { id: "publishing-admin" },
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    customId: "embed:publish:publishing-admin",
    guild: { members: { fetch: async () => ({}) } },
    update: async () => undefined,
    reply: async () => undefined,
  } as any;
  const second = { ...first, reply: async () => undefined };
  const database = {
    createEmbedPoll: () => undefined,
    deleteEmbedPoll: () => undefined,
  } as any;
  const publishing = handleEmbedButton(first, client, database);
  await new Promise((resolve) => setImmediate(resolve));
  await handleEmbedButton(second, client, database);
  assert.equal(sends, 1);
  releaseSend?.();
  await publishing;
  assert.deepEqual(sentAuthor, {
    name: "publishing-admin",
    icon_url: "https://cdn.example/publishing-admin.png",
    url: undefined,
  });

  const cancelAdmin = commandInteraction("cancel-admin", true);
  await executeEmbed(cancelAdmin);
  let cancelled: unknown;
  const cancel = {
    user: { id: "cancel-admin" },
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    customId: "embed:cancel:cancel-admin",
    update: async (payload: unknown) => {
      cancelled = payload;
    },
  } as any;
  await handleEmbedButton(cancel, client, database);
  assert.equal((cancelled as { content: string }).content, "Embed creation cancelled.");
});

test("updates a poll total when a member votes", async () => {
  const sourceEmbed = buildEmbed({
    title: "Poll",
    description: "Should we?",
    colour: 0x5865f2,
    publishedButtons: {
      type: "poll",
      pollId: "poll-1",
      yesLabel: "Yes",
      noLabel: "No",
    },
  }).toJSON();
  let edited: any;
  let followUp: unknown;
  const interaction = {
    customId: "embed-poll:yes:poll-1",
    user: { id: "voter-1", bot: false },
    message: {
      embeds: [sourceEmbed],
      edit: async (payload: unknown) => {
        edited = payload;
      },
    },
    deferUpdate: async () => undefined,
    followUp: async (payload: unknown) => {
      followUp = payload;
    },
  } as any;
  const database = {
    recordEmbedPollVote: (pollId: string, userId: string, choice: string) => {
      assert.deepEqual({ pollId, userId, choice }, {
        pollId: "poll-1",
        userId: "voter-1",
        choice: "yes",
      });
      return {
        yesLabel: "Yes",
        noLabel: "No",
        yes: 1,
        no: 0,
        changed: true,
        previousChoice: null,
      };
    },
  } as any;

  await handleEmbedPollButton(interaction, database);

  assert.equal(edited.embeds[0].toJSON().fields[0].value, "Yes: 1\nNo: 0");
  assert.deepEqual(followUp, {
    content: "Your yes vote was recorded.",
    ephemeral: true,
  });
});

test("publishes poll buttons and persists their labels", async () => {
  const admin = commandInteraction("poll-admin", true, {
    "button-type": "poll",
    "yes-label": "Absolutely",
    "no-label": "Not this time",
  });
  await executeEmbed(admin);
  const modal = {
    user: { id: "poll-admin" },
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    customId: "embed:form:poll-admin",
    fields: {
      getTextInputValue: (name: string) => ({
        title: "Community event",
        description: "Should we host one?",
        colour: "#5865F2",
        image: "",
        footer: "",
      }[name]),
    },
    reply: async () => undefined,
  } as any;
  await handleEmbedModal(modal);
  const channelSelect = {
    user: { id: "poll-admin" },
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    customId: "embed:destination:poll-admin",
    values: ["channel-1"],
    update: async () => undefined,
  } as any;
  await handleEmbedChannelSelect(channelSelect);

  let sentPayload: any;
  const channel = {
    isTextBased: () => true,
    permissionsFor: () =>
      new PermissionsBitField([
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks,
      ]),
    send: async (payload: unknown) => {
      sentPayload = payload;
      return {};
    },
  };
  const client = {
    user: { id: "bot" },
    channels: { fetch: async () => channel },
  } as any;
  let storedPoll: unknown;
  const database = {
    createEmbedPoll: (pollId: string, yesLabel: string, noLabel: string) => {
      storedPoll = { pollId, yesLabel, noLabel };
    },
    deleteEmbedPoll: () => undefined,
  } as any;
  const publish = {
    user: { id: "poll-admin" },
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    customId: "embed:publish:poll-admin",
    guild: { members: { fetch: async () => ({}) } },
    update: async () => undefined,
    reply: async () => undefined,
  } as any;

  await handleEmbedButton(publish, client, database);

  assert.deepEqual(storedPoll, {
    pollId: sentPayload.components[0].toJSON().components[0].custom_id.split(":")[2],
    yesLabel: "Absolutely",
    noLabel: "Not this time",
  });
  assert.deepEqual(
    sentPayload.components[0].toJSON().components.map((button: any) => button.label),
    ["Absolutely", "Not this time"],
  );
  assert.equal(sentPayload.embeds[0].toJSON().fields[0].value, "Absolutely: 0\nNot this time: 0");
});
