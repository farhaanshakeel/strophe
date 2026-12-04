import assert from "node:assert/strict";
import test from "node:test";
import { ButtonStyle, MessageFlags, PermissionsBitField } from "discord.js";
import {
  buttonCommand,
  executeButtons,
  handleButtonAction,
  parseButtonDefinitions,
} from "../src/commands/buttons";

test("defines an administrator-only button command and guide", () => {
  const command = buttonCommand.toJSON();
  assert.equal(command.default_member_permissions, String(PermissionsBitField.Flags.Administrator));
  assert.deepEqual(command.options?.map((option) => option.name), ["create", "guide"]);
});

test("shows an embedded guide with a working next-response example", async () => {
  let response: any;
  const interaction = {
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    options: { getSubcommand: () => "guide" },
    reply: async (payload: unknown) => {
      response = payload;
    },
  } as any;

  await executeButtons(interaction, { user: { id: "bot" } }, {} as any);

  assert.equal(response.flags, MessageFlags.Ephemeral);
  const guide = response.embeds[0].toJSON();
  assert.equal(guide.title, "Button guide");
  assert.ok(guide.fields.some((field: { value: string }) =>
    field.value.includes("Continue | next-public | First response >> Second response"),
  ));
  assert.ok(guide.fields.some((field: { value: string }) =>
    field.value.includes("next-private"),
  ));
});

test("parses mixed styles, links, polls, role actions, replies, and next sequences", () => {
  const buttons = parseButtonDefinitions([
    "Blue | primary",
    "Grey | secondary",
    "Green | success",
    "Red | danger",
    "Rules | link | https://example.com/rules",
    "Yes | poll-yes",
    "No | poll-no",
    "Members | role | <@&123456789012345678> | success",
    "I agree | verify | <@&123456789012345678>",
    "Info | reply | Private details",
    "Done | confirm | danger",
    "Next public | next-public | First >> Second",
    "Next private | next-private | Private first >> Private second",
  ].join("\n"));

  assert.deepEqual(buttons.slice(0, 4).map((button) => button.style), [
    ButtonStyle.Primary,
    ButtonStyle.Secondary,
    ButtonStyle.Success,
    ButtonStyle.Danger,
  ]);
  assert.equal(buttons[4]?.kind, "link");
  assert.equal(buttons[4]?.value, "https://example.com/rules");
  assert.equal(buttons[5]?.kind, "poll_yes");
  assert.equal(buttons[6]?.kind, "poll_no");
  assert.equal(buttons[7]?.roleId, "123456789012345678");
  assert.equal(buttons[7]?.style, ButtonStyle.Success);
  assert.equal(buttons[8]?.kind, "verify");
  assert.equal(buttons[9]?.value, "Private details");
  assert.equal(buttons[10]?.style, ButtonStyle.Danger);
  assert.deepEqual(buttons[11]?.nextMessages, ["First", "Second"]);
  assert.equal(buttons[11]?.kind, "next_public");
  assert.equal(buttons[12]?.kind, "next_private");
});

test("rejects malformed buttons and incomplete poll pairs", () => {
  assert.throws(() => parseButtonDefinitions("Open | link | javascript:alert(1)"), /HTTP or HTTPS/);
  assert.throws(() => parseButtonDefinitions("Members | role | not-a-role"), /role ID/);
  assert.throws(() => parseButtonDefinitions("Yes | poll-yes"), /exactly one poll-yes/);
  assert.throws(() => parseButtonDefinitions("Next | next-public | First >> "), /next messages/);
  assert.throws(() => parseButtonDefinitions("Wait | toString"), /unknown type/);
});

function commandInteraction(buttons: string, channel: any, guild: any): any {
  const responses: string[] = [];
  return {
    user: { id: "admin" },
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    guildId: "guild-1",
    guild,
    options: {
      getSubcommand: () => "create",
      getString: (name: string) =>
        name === "buttons" ? buttons : name === "message" ? "Choose an option" : null,
      getChannel: () => channel,
    },
    deferReply: async () => undefined,
    editReply: async (content: string) => {
      responses.push(content);
    },
    responses,
  };
}

test("publishes mixed button rows and persists actions and poll labels", async () => {
  const role = {
    id: "123456789012345678",
    name: "Member",
    position: 1,
    permissions: { has: () => false },
  };
  const guild = {
    members: {
      fetchMe: async () => ({
        permissions: { has: () => true },
        roles: { highest: { position: 10 } },
      }),
    },
    roles: { fetch: async () => role },
    id: "guild-1",
  };
  let published: any;
  const channel = {
    guildId: "guild-1",
    permissionsFor: () => ({ has: () => true }),
    send: async (payload: unknown) => {
      published = payload;
    },
  };
  let storedActions: any[] = [];
  let storedPoll: unknown;
  const database = {
    createButtonActions: (actions: any[]) => {
      storedActions = actions;
    },
    createEmbedPoll: (pollId: string, yes: string, no: string) => {
      storedPoll = { pollId, yes, no };
    },
    deleteButtonActions: () => undefined,
    deleteEmbedPoll: () => undefined,
  } as any;
  const interaction = commandInteraction(
    [
      "Open | primary",
      "Rules | link | https://example.com/rules",
      "Absolutely | poll-yes",
      "Not today | poll-no",
      "Members | role | 123456789012345678",
      "Details | reply | A private response",
      "Next | next-public | First >> Second",
    ].join("\n"),
    channel,
    guild,
  );

  await executeButtons(interaction, { user: { id: "bot" } }, database);

  assert.equal(published.content, "Choose an option");
  assert.equal(published.components.length, 2);
  assert.equal(
    published.components.flatMap((row: any) => row.toJSON().components).length,
    7,
  );
  assert.equal(published.embeds[0].toJSON().fields[0].value, "Absolutely: 0\nNot today: 0");
  assert.deepEqual(storedPoll, {
    pollId: published.components[0].toJSON().components[2].custom_id.split(":")[2],
    yes: "Absolutely",
    no: "Not today",
  });
  assert.deepEqual(storedActions.map((action) => action.actionType), [
    "style",
    "role",
    "reply",
    "next_public",
  ]);
  assert.match(interaction.responses[0], /Button message published/);
});

test("prevents publishing a role button that grants Administrator", async () => {
  const guild = {
    members: {
      fetchMe: async () => ({
        permissions: { has: () => true },
        roles: { highest: { position: 10 } },
      }),
    },
    roles: {
      fetch: async () => ({
        id: "123456789012345678",
        name: "Admin",
        position: 1,
        permissions: {
          has: (permission: bigint) =>
            permission === PermissionsBitField.Flags.Administrator,
        },
      }),
    },
    id: "guild-1",
  };
  const channel = {
    guildId: "guild-1",
    permissionsFor: () => ({ has: () => true }),
    send: async () => {
      throw new Error("Should not send.");
    },
  };
  let response = "";
  const interaction = commandInteraction(
    "Admin access | role | 123456789012345678",
    channel,
    guild,
  );
  interaction.editReply = async (content: string) => {
    response = content;
  };

  await executeButtons(interaction, { user: { id: "bot" } }, {} as any);

  assert.match(response, /cannot include administrative permissions/);
});

test("posts public next responses and keeps custom replies private", async () => {
  const replies: string[] = [];
  const publicMessages: unknown[] = [];
  const interaction = {
    customId: "button-action:next-action",
    user: { id: "member", bot: false },
    deferReply: async () => undefined,
    channel: {
      send: async (payload: unknown) => {
        publicMessages.push(payload);
      },
    },
    editReply: async (content: string) => {
      replies.push(content);
    },
  } as any;
  const database = {
    getButtonAction: (actionId: string) => ({
      actionId,
      actionType: "next_public",
      roleId: null,
      responseText: null,
      nextMessages: ["First response"],
    }),
    advanceButtonSequence: () => "First response",
  } as any;

  await handleButtonAction(interaction, database);

  assert.deepEqual(publicMessages, [{
    content: "First response",
    allowedMentions: { parse: [] },
  }]);
  assert.deepEqual(replies, ["The next response was posted publicly."]);

  interaction.customId = "button-action:reply-action";
  database.getButtonAction = (actionId: string) => ({
    actionId,
    actionType: "reply",
    roleId: null,
    responseText: "This stays private.",
    nextMessages: [],
  });
  replies.length = 0;
  await handleButtonAction(interaction, database);
  assert.deepEqual(replies, ["This stays private."]);

  interaction.customId = "button-action:next-private-action";
  database.getButtonAction = (actionId: string) => ({
    actionId,
    actionType: "next_private",
    roleId: null,
    responseText: null,
    nextMessages: ["Private next response"],
  });
  database.advanceButtonSequence = () => "Private next response";
  replies.length = 0;
  publicMessages.length = 0;
  await handleButtonAction(interaction, database);
  assert.deepEqual(replies, ["Private next response"]);
  assert.deepEqual(publicMessages, []);
});

test("verify buttons assign their configured role without toggling it", async () => {
  const assignedRoles: unknown[] = [];
  const replies: string[] = [];
  const role = {
    id: "123456789012345678",
    name: "Verified",
    position: 1,
    permissions: { has: () => false },
  };
  const member = {
    roles: {
      cache: { has: () => false },
      add: async (assigned: unknown) => {
        assignedRoles.push(assigned);
      },
    },
  };
  const interaction = {
    customId: "button-action:verify-action",
    user: { id: "member", bot: false },
    guild: {
      id: "guild-1",
      roles: { fetch: async () => role },
      members: {
        fetchMe: async () => ({
          permissions: { has: () => true },
          roles: { highest: { position: 10 } },
        }),
        fetch: async () => member,
      },
    },
    deferReply: async () => undefined,
    editReply: async (content: string) => {
      replies.push(content);
    },
  } as any;
  const database = {
    getButtonAction: () => ({
      actionId: "verify-action",
      actionType: "verify",
      roleId: role.id,
      responseText: null,
      nextMessages: [],
    }),
  } as any;

  await handleButtonAction(interaction, database);

  assert.deepEqual(assignedRoles, [role]);
  assert.deepEqual(replies, [
    "You accepted the rules and are verified with the Verified role.",
  ]);
});
