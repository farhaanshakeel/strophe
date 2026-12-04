import assert from "node:assert/strict";
import test from "node:test";
import { ChannelType, PermissionsBitField } from "discord.js";
import { executeMessage, messageCommand } from "../src/commands/message";

test("message command is administrator-only and accepts content, a channel or ID, and an optional title", () => {
  const command = messageCommand.toJSON();

  assert.equal(
    command.default_member_permissions,
    String(PermissionsBitField.Flags.Administrator),
  );
  assert.deepEqual(command.options?.map((option) => option.name), [
    "content",
    "channel",
    "channel_id",
    "title",
  ]);
  assert.deepEqual(command.options?.[1]?.channel_types, undefined);
  assert.equal(command.options?.[0]?.required, true);
  assert.equal(command.options?.[1]?.required, false);
});

test("sends plain text to the selected channel", async () => {
  let sent: unknown;
  let reply: unknown;
  const interaction = {
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    guildId: "guild-1",
    guild: {
      channels: {
        fetch: async () => ({
          guildId: "guild-1",
          isTextBased: () => true,
          send: async (payload: unknown) => {
            sent = payload;
          },
        }),
      },
    },
    options: {
      getChannel: () => ({ id: "channel-1" }),
      getString: (name: string) => {
        if (name === "content") return "  Hello, everyone!  ";
        return null;
      },
    },
    reply: async (payload: unknown) => {
      reply = payload;
    },
  } as any;

  await executeMessage(interaction);

  assert.deepEqual(sent, { content: "Hello, everyone!" });
  assert.deepEqual(reply, { content: "Message sent.", ephemeral: true });
});

test("defaults to the channel where the command was used", async () => {
  let fetchedId: string | undefined;
  let sent: unknown;
  let reply: unknown;
  const interaction = {
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    guildId: "guild-1",
    channelId: "current-channel",
    guild: {
      channels: {
        fetch: async (id: string) => {
          fetchedId = id;
          return {
            guildId: "guild-1",
            isTextBased: () => true,
            send: async (payload: unknown) => {
              sent = payload;
            },
          };
        },
      },
    },
    options: {
      getChannel: () => null,
      getString: (name: string) =>
        name === "content" ? "  Hello here!  " : null,
    },
    reply: async (payload: unknown) => {
      reply = payload;
    },
  } as any;

  await executeMessage(interaction);

  assert.equal(fetchedId, "current-channel");
  assert.deepEqual(sent, { content: "Hello here!" });
  assert.deepEqual(reply, { content: "Message sent.", ephemeral: true });
});

test("resolves a channel ID and creates a forum post when a title is provided", async () => {
  let fetchedId: string | undefined;
  let created: unknown;
  let reply: unknown;
  const interaction = {
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    guildId: "guild-1",
    guild: {
      channels: {
        fetch: async (id: string) => {
          fetchedId = id;
          return {
            guildId: "guild-1",
            type: ChannelType.GuildForum,
            threads: {
              create: async (payload: unknown) => {
                created = payload;
              },
            },
          };
        },
      },
    },
    options: {
      getChannel: () => null,
      getString: (name: string) => {
        if (name === "content") return "  Welcome!  ";
        if (name === "channel_id") return "123456789012345678";
        if (name === "title") return "  Introductions  ";
        return null;
      },
    },
    reply: async (payload: unknown) => {
      reply = payload;
    },
  } as any;

  await executeMessage(interaction);

  assert.equal(fetchedId, "123456789012345678");
  assert.deepEqual(created, {
    name: "Introductions",
    message: {
      content: "Welcome!",
      allowedMentions: { parse: [] },
    },
  });
  assert.deepEqual(reply, { content: "Forum post created.", ephemeral: true });
});

test("rejects users without administrator permission", async () => {
  let reply: unknown;
  const interaction = {
    memberPermissions: new PermissionsBitField(),
    reply: async (payload: unknown) => {
      reply = payload;
    },
  } as any;

  await executeMessage(interaction);

  assert.deepEqual(reply, {
    content: "Only administrators can send messages with this command.",
    ephemeral: true,
  });
});
