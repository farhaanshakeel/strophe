import assert from "node:assert/strict";
import test from "node:test";
import { pingCommand } from "../src/commands/ping";

test("ping command has the expected definition", () => {
  const definition = pingCommand.toJSON();

  assert.equal(definition.name, "ping");
  assert.equal(definition.description, "Check whether Strophe is responding.");
  assert.equal(definition.type, 1);
});
