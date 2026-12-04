import assert from "node:assert/strict";
import test from "node:test";
import { PermissionsBitField } from "discord.js";
import { contestsCommand, executeContests } from "../src/commands/contests";

test("contest wins command is administrator-only and accepts a member and quantity", () => {
  const command = contestsCommand.toJSON();
  const add = command.options?.[0];

  assert.equal(
    command.default_member_permissions,
    String(PermissionsBitField.Flags.Administrator),
  );
  assert.equal(add?.name, "add");
  assert.deepEqual(add?.options?.map((option) => option.name), ["member", "amount"]);
});

test("adds the requested number of contest wins to the selected member", async () => {
  let added: { memberId: string; amount: number } | undefined;
  let reply: unknown;
  const interaction = {
    memberPermissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator),
    options: {
      getMember: () => ({ id: "member-1" }),
      getInteger: () => 2,
    },
    reply: async (payload: unknown) => {
      reply = payload;
    },
  } as any;
  const database = {
    getOrCreateProfile: (memberId: string) => ({ userId: memberId }),
    addContestsWon: (memberId: string, amount: number) => {
      added = { memberId, amount };
      return { userId: memberId, contestsWon: 5 };
    },
  } as any;

  await executeContests(interaction, database);

  assert.deepEqual(added, { memberId: "member-1", amount: 2 });
  assert.deepEqual(reply, {
    content: "Added 2 contest wins to <@member-1>. Their total is now 5.",
    ephemeral: true,
  });
});

test("rejects contest-win awards from non-administrators", async () => {
  let reply: unknown;
  const interaction = {
    memberPermissions: new PermissionsBitField(),
    reply: async (payload: unknown) => {
      reply = payload;
    },
  } as any;

  await executeContests(interaction, {} as any);

  assert.deepEqual(reply, {
    content: "Only administrators can add contest wins.",
    ephemeral: true,
  });
});
