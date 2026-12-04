import assert from "node:assert/strict";
import test from "node:test";
import { Message } from "discord.js";
import { createChatActivityHandler } from "../src/chat-activity";

const CHANNEL_ID = "1523340138736914603";

function createMessage({
  channelId = CHANNEL_ID,
  content = "I heard a meow",
  bot = false,
  sendable = true,
}: {
  channelId?: string;
  content?: string;
  bot?: boolean;
  sendable?: boolean;
} = {}): { message: Message; sent: unknown[] } {
  const sent: unknown[] = [];
  const message = {
    author: { bot },
    channelId,
    content,
    channel: {
      isSendable: () => sendable,
      send: async (payload: unknown) => {
        sent.push(payload);
      },
    },
  } as unknown as Message;

  return { message, sent };
}

test("sends the configured reply for a matching message in the configured channel", async () => {
  const { message, sent } = createMessage();
  const handleMessage = createChatActivityHandler(() => 0.1, () => 1_000);

  await handleMessage(message);

  assert.deepEqual(sent, [{
    content: "<@1231615153955672145> is meowing, like you for funsies",
    allowedMentions: { users: ["1231615153955672145"] },
  }]);
});

test("ignores bots, other channels, and messages without the trigger", async () => {
  const handleMessage = createChatActivityHandler(() => 0.1, () => 1_000);
  const ignoredMessages = [
    createMessage({ bot: true }),
    createMessage({ channelId: "another-channel" }),
    createMessage({ content: "cat noises" }),
  ];

  for (const { message, sent } of ignoredMessages) {
    await handleMessage(message);
    assert.deepEqual(sent, []);
  }
});

test("applies the 20 percent chance and 30-minute cooldown", async () => {
  let currentTime = 1_000;
  let chance = 0.2;
  const handleMessage = createChatActivityHandler(() => chance, () => currentTime);
  const first = createMessage();
  const second = createMessage();

  await handleMessage(first.message);
  assert.deepEqual(first.sent, []);

  chance = 0.19;
  await handleMessage(first.message);
  await handleMessage(second.message);
  assert.equal(first.sent.length, 1);
  assert.deepEqual(second.sent, []);

  currentTime += 30 * 60 * 1000;
  await handleMessage(second.message);
  assert.equal(second.sent.length, 1);
});

test("does not consume the cooldown when the channel cannot send", async () => {
  let currentTime = 1_000;
  const handleMessage = createChatActivityHandler(() => 0.1, () => currentTime);
  const unsendable = createMessage({ sendable: false });
  const sendable = createMessage();

  await handleMessage(unsendable.message);
  await handleMessage(sendable.message);

  assert.deepEqual(unsendable.sent, []);
  assert.equal(sendable.sent.length, 1);
});
