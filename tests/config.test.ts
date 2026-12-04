import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/config";

test("loadConfig rejects missing required variables", () => {
  assert.throws(
    () => loadConfig({ DISCORD_TOKEN: "token", DISCORD_CLIENT_ID: "client" }),
    /DISCORD_GUILD_ID/,
  );
});

test("loadConfig returns trimmed required values", () => {
  assert.deepEqual(
    loadConfig({
      DISCORD_TOKEN: " token ",
      DISCORD_CLIENT_ID: " client ",
      DISCORD_GUILD_ID: " guild ",
    }),
    {
      token: "token",
      clientId: "client",
      guildId: "guild",
    },
  );
});

