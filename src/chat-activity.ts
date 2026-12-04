import { Message } from "discord.js";

const CHAT_ACTIVITY_CHANNEL_ID = "1523340138736914603";
const CHAT_ACTIVITY_TRIGGER = /\bmeow\b/i;
const CHAT_ACTIVITY_REPLY = "<@1231615153955672145> is meowing, like you for funsies";
const CHAT_ACTIVITY_MENTION_USER_ID = "1231615153955672145";
const CHAT_ACTIVITY_REPLY_CHANCE = 0.2;
const CHAT_ACTIVITY_COOLDOWN_MS = 30 * 60 * 1000;

export function createChatActivityHandler(
  random: () => number = Math.random,
  now: () => number = Date.now,
): (message: Message) => Promise<void> {
  let lastSentAt = Number.NEGATIVE_INFINITY;

  return async (message: Message): Promise<void> => {
    if (
      message.author.bot ||
      message.channelId !== CHAT_ACTIVITY_CHANNEL_ID ||
      !CHAT_ACTIVITY_TRIGGER.test(message.content) ||
      now() - lastSentAt < CHAT_ACTIVITY_COOLDOWN_MS ||
      random() >= CHAT_ACTIVITY_REPLY_CHANCE ||
      !message.channel.isSendable()
    ) {
      return;
    }

    lastSentAt = now();
    await message.channel.send({
      content: CHAT_ACTIVITY_REPLY,
      allowedMentions: { users: [CHAT_ACTIVITY_MENTION_USER_ID] },
    });
  };
}
