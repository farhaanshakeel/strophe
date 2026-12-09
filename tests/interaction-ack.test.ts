import assert from "node:assert/strict";
import test from "node:test";
import {
  ChatInputCommandInteraction,
  MessageFlags,
} from "discord.js";
import { executePing } from "../src/commands/ping";
import { deferSlashCommand } from "../src/interaction-ack";

function mockInteraction(
  commandName: string,
  subcommand = "view",
): ChatInputCommandInteraction & { calls: unknown[] } {
  const calls: unknown[] = [];
  const interaction: {
    commandName: string;
    deferred: boolean;
    replied: boolean;
    options: { getSubcommand: () => string };
    deferReply: (options: unknown) => Promise<void>;
    editReply: (options: unknown) => Promise<void>;
    reply: (options: unknown) => Promise<void>;
    calls: unknown[];
  } = {
    commandName,
    deferred: false,
    replied: false,
    options: {
      getSubcommand: () => subcommand,
    },
    deferReply: async (options: unknown) => {
      calls.push(["deferReply", options]);
      interaction.deferred = true;
    },
    editReply: async (options: unknown) => {
      calls.push(["editReply", options]);
    },
    reply: async (options: unknown) => {
      calls.push(["reply", options]);
    },
    calls,
  };
  return interaction as unknown as ChatInputCommandInteraction & { calls: unknown[] };
}

test("ping is deferred publicly and its reply edits the deferred response", async () => {
  const interaction = mockInteraction("ping");
  const acknowledged = await deferSlashCommand(interaction);
  await acknowledged.deferReply({ flags: MessageFlags.Ephemeral });
  await executePing(acknowledged);

  assert.deepEqual(interaction.calls, [
    ["deferReply", {}],
    ["editReply", "Pong!"],
  ]);
});

test("private slash-command replies keep their deferred visibility", async () => {
  const interaction = mockInteraction("contests");
  const acknowledged = await deferSlashCommand(interaction);
  await acknowledged.reply({
    content: "Done.",
    ephemeral: true,
    flags: MessageFlags.Ephemeral,
  });

  assert.deepEqual(interaction.calls, [
    ["deferReply", { flags: MessageFlags.Ephemeral }],
    ["editReply", { content: "Done." }],
  ]);
});

test("profile view stays public while profile edit is deferred privately", async () => {
  const viewInteraction = mockInteraction("profile", "view");
  await deferSlashCommand(viewInteraction);
  const editInteraction = mockInteraction("profile", "edit");
  await deferSlashCommand(editInteraction);

  assert.deepEqual(viewInteraction.calls[0], ["deferReply", {}]);
  assert.deepEqual(editInteraction.calls[0], [
    "deferReply",
    { flags: MessageFlags.Ephemeral },
  ]);
});
