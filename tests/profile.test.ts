import assert from "node:assert/strict";
import { ChatInputCommandInteraction, User } from "discord.js";
import test from "node:test";
import {
  createProfileEmbed,
  executeProfile,
  getDisplayName,
  profileCommand,
} from "../src/commands/profile";
import { MemberProfile } from "../src/database";

function createUser(displayName: string): User {
  return {
    displayName,
    displayAvatarURL: () => "https://cdn.example/user-avatar.png",
  } as User;
}

function createInteraction(guild: unknown): ChatInputCommandInteraction {
  return { guild } as ChatInputCommandInteraction;
}

test("profile command defines view and edit subcommands without introduction sync", () => {
  const definition = profileCommand.toJSON();
  const subcommands = definition.options ?? [];

  assert.equal(definition.name, "profile");
  assert.deepEqual(
    subcommands.map((option) => option.name),
    ["view", "edit"],
  );
  assert.equal(subcommands[0]?.options?.[0]?.name, "user");
  assert.equal(subcommands[1]?.options?.[0]?.name, "about");
  assert.equal(subcommands[1]?.options?.[1]?.name, "interests");
  assert.equal(subcommands[1]?.options?.[2]?.name, "genres");
  assert.deepEqual(
    subcommands[1]?.options?.map((option) => option.name),
    ["about", "interests", "genres"],
  );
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

test("profile view applies the joined date override for Discord user ID", async () => {
  const profile: MemberProfile = {
    userId: "1313508881351053372",
    about: "",
    writingInterests: "",
    preferredGenres: "",
    favouriteWorks: "",
    contestsWon: 0,
    aboutManuallyEdited: false,
    introductionMessageId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const user = {
    ...createUser("Target member"),
    id: "1313508881351053372",
  } as User;
  let deferred = false;
  let replyPayload: {
    embeds?: Array<{ toJSON: () => { fields?: Array<{ name: string; value: string }> } }>;
  } | undefined;
  const interaction = {
    guild: {
      members: {
        fetch: async () => ({
          displayName: "Target member",
          joinedAt: new Date("2026-01-15T00:00:00.000Z"),
          displayAvatarURL: () => "https://cdn.example/user-avatar.png",
        }),
      },
    },
    user,
    options: {
      getSubcommand: () => "view",
      getUser: () => user,
    },
    deferReply: async () => {
      deferred = true;
    },
    editReply: async (payload: typeof replyPayload) => {
      replyPayload = payload;
    },
  } as unknown as ChatInputCommandInteraction;
  const database = {
    getOrCreateProfile: () => profile,
    getSPoints: () => 0,
  } as unknown as import("../src/database").ProfileDatabase;

  await executeProfile(interaction, database);

  assert.equal(deferred, true);
  assert.equal(
    replyPayload?.embeds?.[0]?.toJSON().fields?.find(
      (field) => field.name === "Joined server",
    )?.value,
    "12 October 2026",
  );
});

test("uses the target member avatar as the profile thumbnail", () => {
  const profile: MemberProfile = {
    userId: "user-1",
    about: "",
    writingInterests: "",
    preferredGenres: "",
    favouriteWorks: "",
    contestsWon: 0,
    aboutManuallyEdited: false,
    introductionMessageId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  assert.equal(
    createProfileEmbed(profile, "Member", null, "https://cdn.example/avatar.png")
      .toJSON().thumbnail?.url,
    "https://cdn.example/avatar.png",
  );
});

test("profile view reply contains S Points and no literary tags", async () => {
  const profile: MemberProfile = {
    userId: "target-user",
    about: "I am a writer.",
    writingInterests: "",
    preferredGenres: "",
    favouriteWorks: "",
    contestsWon: 0,
    aboutManuallyEdited: false,
    introductionMessageId: "intro-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  let replyPayload: { content?: string; embeds?: Array<{ toJSON: () => { fields?: Array<{ name: string; value: string }> } }> } | undefined;
  const user = createUser("Target member");
  let deferred = false;
  const interaction = {
    guild: null,
    user,
    options: {
      getSubcommand: () => "view",
      getUser: () => user,
    },
    deferReply: async () => {
      deferred = true;
    },
    editReply: async (payload: typeof replyPayload) => {
      replyPayload = payload;
    },
  } as unknown as ChatInputCommandInteraction;
  const database = {
    getOrCreateProfile: () => profile,
    getSPoints: () => 12,
  } as unknown as import("../src/database").ProfileDatabase;

  await executeProfile(interaction, database);

  assert.equal(deferred, true);
  assert.equal(replyPayload?.content, undefined);
  assert.equal(
    replyPayload?.embeds?.[0]?.toJSON().fields?.find((field) => field.name === "S Points")?.value,
    "12",
  );
  assert.equal(
    replyPayload?.embeds?.[0]?.toJSON().fields?.find((field) => field.name === "Contests won")?.value,
    "0",
  );
});

test("profile edit confirmation is visible only to the editing member", async () => {
  const profile: MemberProfile = {
    userId: "member-1",
    about: "Updated bio",
    writingInterests: "",
    preferredGenres: "",
    favouriteWorks: "",
    contestsWon: 0,
    aboutManuallyEdited: true,
    introductionMessageId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const user = { ...createUser("Member"), id: "member-1" } as User;
  let deferOptions: { ephemeral?: boolean } | undefined;
  let replyPayload: { content?: string; ephemeral?: boolean } | undefined;
  const interaction = {
    guild: null,
    user,
    options: {
      getSubcommand: () => "edit",
      getString: (name: string) => name === "about" ? "Updated bio" : null,
    },
    deferReply: async (options: typeof deferOptions) => {
      deferOptions = options;
    },
    editReply: async (payload: typeof replyPayload) => {
      replyPayload = payload;
    },
  } as unknown as ChatInputCommandInteraction;
  const database = {
    getOrCreateProfile: () => ({ ...profile, about: "" }),
    updateAbout: () => profile,
    getSPoints: () => 0,
  } as unknown as import("../src/database").ProfileDatabase;

  await executeProfile(interaction, database);

  assert.equal(deferOptions?.ephemeral, true);
  assert.equal(replyPayload?.content, "Your profile was updated.");
});

