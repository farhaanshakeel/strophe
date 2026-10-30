import assert from "node:assert/strict";
import test from "node:test";
import { profileCommand } from "../src/commands/profile";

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
