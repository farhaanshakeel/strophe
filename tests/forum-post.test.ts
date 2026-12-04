import assert from "node:assert/strict";
import test from "node:test";
import { ChannelType, PermissionsBitField } from "discord.js";
import { executeForumPost, forumPostCommand } from "../src/commands/forum-post";

test("forum post command is administrator-only and accepts a forum, title, and content", () => {
  const command = forumPostCommand.toJSON();

  assert.equal(
    command.default_member_permissions,
    String(PermissionsBitField.Flags.Administrator),
  );
  assert.deepEqual(command.options?.map((option) => option.name), [
    "channel",
    "title",
    "content",
  ]);
  assert.deepEqual(command.options?.[0]?.channel_types, [ChannelType.GuildForum]);
});

test("creates a forum post with the supplied title and content", async () => {
  let created: unknown;
  let reply: unknown;
  const interaction = {
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    guildId: "guild-1",
    options: {
      getChannel: () => ({
        guildId: "guild-1",
        threads: {
          create: async (options: unknown) => {
            created = options;
          },
        },
      }),
      getString: (name: string) => name === "title" ? "  Announcements  " : "  Hello!  ",
    },
    reply: async (payload: unknown) => {
      reply = payload;
    },
  } as any;

  await executeForumPost(interaction);

  assert.deepEqual(created, {
    name: "Announcements",
    message: {
      content: "Hello!",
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

  await executeForumPost(interaction);

  assert.deepEqual(reply, {
    content: "Only administrators can create forum posts with this command.",
    ephemeral: true,
  });
});

test("rejects empty title or content", async () => {
  for (const [title, content, expected] of [
    ["  ", "Hello", "Forum post title cannot be empty."],
    ["Title", "  ", "Forum post content cannot be empty."],
  ]) {
    let reply: unknown;
    const interaction = {
      memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
      guildId: "guild-1",
      options: {
        getChannel: () => ({ guildId: "guild-1" }),
        getString: (name: string) => name === "title" ? title : content,
      },
      reply: async (payload: unknown) => {
        reply = payload;
      },
    } as any;

    await executeForumPost(interaction);

    assert.deepEqual(reply, { content: expected, ephemeral: true });
  }
});
