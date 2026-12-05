import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig, loadDiscordConfig } from "../src/config";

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
      MONGODB_URI: " mongodb://localhost:27017 ",
      MONGODB_DATABASE: " strophe ",
    }),
    {
      token: "token",
      clientId: "client",
      guildId: "guild",
      mongodbUri: "mongodb://localhost:27017",
      mongodbDatabase: "strophe",
    },
  );
});

test("loadDiscordConfig does not require database credentials", () => {
  assert.deepEqual(
    loadDiscordConfig({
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

