import assert from "node:assert/strict";
import test from "node:test";
import { MessageFlags, PermissionsBitField } from "discord.js";
import {
  SP_POINTS_SESSION_TIMEOUT_MS,
  executeSPoints,
  handleSPointsButton,
  spointsCommand,
  validateManualAward,
} from "../src/commands/spoints";

test("defines the administrator-only /spoints add command", () => {
  const command = spointsCommand.toJSON();
  assert.equal(command.default_member_permissions, String(PermissionsBitField.Flags.Administrator));
  assert.deepEqual(command.options?.map((option) => option.name), ["add"]);
  assert.deepEqual(
    command.options?.[0]?.options?.map((option) => option.name),
    ["member", "amount", "reason"],
  );
});

test("validates manual award input", () => {
  assert.equal(validateManualAward(3, "  Recognition  "), "Recognition");
  assert.throws(() => validateManualAward(0, "Reason"), /positive integer/);
  assert.throws(() => validateManualAward(1.5, "Reason"), /positive integer/);
  assert.throws(() => validateManualAward(1, " "), /empty/);
});

function commandInteraction(administrator: boolean): any {
  return {
    id: "award-interaction",
    user: { id: "admin-1" },
    memberPermissions: administrator
      ? new PermissionsBitField(PermissionsBitField.Flags.Administrator)
      : new PermissionsBitField(),
    deferReply: async () => undefined,
    editReply: async () => undefined,
  };
}

test("rejects unauthorised award commands", async () => {
  const interaction = commandInteraction(false);
  let response: unknown;
  let deferred: unknown;
  interaction.deferReply = async (payload: unknown) => {
    deferred = payload;
  };
  interaction.editReply = async (payload: unknown) => {
    response = payload;
  };
  await executeSPoints(interaction);
  assert.deepEqual(deferred, { flags: MessageFlags.Ephemeral });
  assert.equal(response, "You are not authorised to award S Points.");
});

test("shows confirmation and isolates confirmation to the initiating administrator", async () => {
  const interaction = commandInteraction(true);
  interaction.options = {
    getMember: () => ({ id: "member-1", displayName: "Writer" }),
    getUser: () => ({ displayName: "Writer" }),
    getInteger: () => 4,
    getString: () => "Helpful feedback",
  };
  let confirmation: any;
  let deferred: unknown;
  interaction.deferReply = async (payload: unknown) => {
    deferred = payload;
  };
  interaction.editReply = async (payload: unknown) => {
    confirmation = payload;
  };
  await executeSPoints(interaction);
  assert.deepEqual(deferred, { flags: MessageFlags.Ephemeral });
  assert.match(confirmation.content, /<@member-1>/);
  assert.match(confirmation.content, /Helpful feedback/);

  const otherAdmin = {
    user: { id: "admin-2" },
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    customId: "spoints:confirm:admin-1",
    reply: async (payload: unknown) => {
      confirmation = payload;
    },
  } as any;
  await handleSPointsButton(otherAdmin, {} as any);
  assert.match(confirmation.content, /not authorised/);
});

test("expires and cancels pending awards", async () => {
  const originalNow = Date.now;
  let now = 1000;
  Date.now = () => now;
  try {
    const interaction = commandInteraction(true);
    interaction.options = {
      getMember: () => ({ id: "member-1", displayName: "Writer" }),
      getUser: () => ({ displayName: "Writer" }),
      getInteger: () => 1,
      getString: () => "Reason",
    };
    interaction.editReply = async () => undefined;
    await executeSPoints(interaction);
    now += SP_POINTS_SESSION_TIMEOUT_MS + 1;
    let response: any;
    await handleSPointsButton({
      user: { id: "admin-1" },
      memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
      customId: "spoints:confirm:admin-1",
      reply: async (payload: unknown) => {
        response = payload;
      },
    } as any, {} as any);
    assert.match(response.content, /expired/);
  } finally {
    Date.now = originalNow;
  }
});
