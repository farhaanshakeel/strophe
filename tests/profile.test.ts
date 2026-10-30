import assert from "node:assert/strict";
import { ChatInputCommandInteraction, User } from "discord.js";
import test from "node:test";
import { getDisplayName, profileCommand } from "../src/commands/profile";

function createUser(displayName: string): User {
  return { displayName } as User;
}

function createInteraction(guild: unknown): ChatInputCommandInteraction {
  return { guild } as ChatInputCommandInteraction;
}

test("profile command defines view and edit subcommands", () => {
  const definition = profileCommand.toJSON();
  const subcommands = definition.options ?? [];

  assert.equal(definition.name, "profile");
  assert.deepEqual(
    subcommands.map((option) => option.name),
    ["view", "edit"],
  );
  assert.equal(subcommands[0]?.options?.[0]?.name, "user");
  assert.equal(subcommands[1]?.options?.[0]?.name, "about");
});

test("getDisplayName falls back when no guild is available", async () => {
  const user = createUser("User display name");

  assert.equal(await getDisplayName(createInteraction(null), user), user.displayName);
});

test("getDisplayName falls back when member lookup rejects", async () => {
  const user = createUser("User display name");
  const interaction = createInteraction({
    members: {
      fetch: async () => {
        throw new Error("lookup failed");
      },
    },
  });

  assert.equal(await getDisplayName(interaction, user), user.displayName);
});

test("getDisplayName uses the fetched member display name", async () => {
  const user = createUser("User display name");
  const interaction = createInteraction({
    members: {
      fetch: async () => ({ displayName: "Member display name" }),
    },
  });

  assert.equal(
    await getDisplayName(interaction, user),
    "Member display name",
  );
});
