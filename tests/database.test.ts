import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  AboutValidationError,
  MAX_ABOUT_LENGTH,
  MAX_PROFILE_FIELD_LENGTH,
  ProfileFieldValidationError,
  validateAbout,
  validateProfileField,
} from "../src/database";
import { copySqliteToMongoDatabase } from "../src/migrate-sqlite-to-mongodb";
import { createTestDatabase, createTestMongoStore } from "./mongo-test-database";

test("creates and retrieves a profile with empty fields", async () => {
  const database = createTestDatabase();
  const profile = await database.getOrCreateProfile("user-1");

  assert.equal(profile.userId, "user-1");
  assert.equal(profile.about, "");
  assert.equal(profile.writingInterests, "");
  assert.equal(profile.preferredGenres, "");
  assert.equal(profile.favouriteWorks, "");
  assert.equal(profile.contestsWon, 0);
  assert.equal(profile.aboutManuallyEdited, false);
  assert.equal(profile.introductionMessageId, null);
  assert.ok(profile.createdAt);
  assert.equal(profile.createdAt, profile.updatedAt);
  assert.deepEqual(await database.getProfile("user-1"), profile);
});

test("rejects duplicate profile creation", async () => {
  const database = createTestDatabase();
  await database.createProfile("user-1");

  await assert.rejects(database.createProfile("user-1"));
});

test("updates and persists profile fields", async () => {
  const database = createTestDatabase();
  await database.createProfile("user-1");

  const updated = await database.updateAbout("user-1", " Writer ");
  await database.updateWritingInterests("user-1", "  Poetry and form  ");
  const profile = await database.updatePreferredGenres("user-1", "  Literary fiction  ");

  assert.equal(profile.about, "Writer");
  assert.equal(profile.writingInterests, "Poetry and form");
  assert.equal(profile.preferredGenres, "Literary fiction");
  assert.ok(new Date(updated.updatedAt) >= new Date(updated.createdAt));
});

test("preserves manually edited About text during introduction updates", async () => {
  const database = createTestDatabase();
  await database.createProfile("user-1");
  await database.updateAbout("user-1", "My chosen introduction");

  const profile = await database.updateFromIntroduction(
    "user-1",
    "Automatically extracted introduction",
    "message-1",
    false,
    "Poetry",
    "Literary fiction",
    "Favourite book",
  );

  assert.equal(profile.about, "My chosen introduction");
  assert.equal(profile.writingInterests, "Poetry");
  assert.equal(profile.preferredGenres, "Literary fiction");
  assert.equal(profile.favouriteWorks, "Favourite book");
  assert.equal(profile.introductionMessageId, "message-1");
});

test("adds contest wins and enforces the maximum", async () => {
  const database = createTestDatabase();
  await database.createProfile("user-1");

  assert.equal((await database.addContestsWon("user-1", 3)).contestsWon, 3);
  await assert.rejects(database.addContestsWon("user-1", 0), /between 1 and/);
  await assert.rejects(database.addContestsWon("user-1", 2_147_483_647), /cannot exceed/);
  assert.equal((await database.getProfile("user-1"))?.contestsWon, 3);
});

test("records one poll vote per member and allows changing a vote", async () => {
  const database = createTestDatabase();
  await database.createEmbedPoll("poll-1", "Absolutely", "No thanks");

  assert.deepEqual(await database.recordEmbedPollVote("poll-1", "member-1", "yes"), {
    yesLabel: "Absolutely",
    noLabel: "No thanks",
    yes: 1,
    no: 0,
    changed: true,
    previousChoice: null,
  });
  assert.equal(
    (await database.recordEmbedPollVote("poll-1", "member-1", "yes")).changed,
    false,
  );
  assert.deepEqual(await database.recordEmbedPollVote("poll-1", "member-1", "no"), {
    yesLabel: "Absolutely",
    noLabel: "No thanks",
    yes: 0,
    no: 1,
    changed: true,
    previousChoice: "yes",
  });
  assert.equal(
    (await database.recordEmbedPollVote("poll-1", "member-2", "yes")).yes,
    1,
  );
});

test("stores button actions and advances sequences independently per member", async () => {
  const database = createTestDatabase();
  await database.createButtonActions([
    {
      actionId: "next-action",
      actionType: "next_public",
      nextMessages: ["First response", "Second response"],
    },
  ]);

  assert.equal((await database.getButtonAction("next-action"))?.actionType, "next_public");
  assert.equal(await database.advanceButtonSequence("next-action", "member-1"), "First response");
  assert.equal(await database.advanceButtonSequence("next-action", "member-1"), "Second response");
  assert.equal(await database.advanceButtonSequence("next-action", "member-1"), null);
  assert.equal(await database.advanceButtonSequence("next-action", "member-2"), "First response");

  await database.deleteButtonActions(["next-action"]);
  assert.equal(await database.getButtonAction("next-action"), null);
});

test("awards approved feedback points only once", async () => {
  const database = createTestDatabase();

  await database.awardApprovedFeedbackExchange("exchange-1", "provider", "recipient");
  await database.awardApprovedFeedbackExchange("exchange-1", "provider", "recipient");

  assert.equal(await database.getSPoints("provider"), 3);
  assert.equal(await database.getSPoints("recipient"), 1);
  assert.equal(await database.getSPoints("other"), 0);
});

test("rejects feedback exchanges with the same participant", async () => {
  const database = createTestDatabase();

  await assert.rejects(
    database.awardApprovedFeedbackExchange("exchange-1", "same-user", "same-user"),
  );
  assert.equal(await database.getSPoints("same-user"), 0);
});

test("records manual awards and prevents duplicate transactions", async () => {
  const database = createTestDatabase();
  const balance = await database.awardManualPoints(
    "member-1",
    7,
    "admin-1",
    "Community contribution",
    "interaction-1",
  );

  assert.equal(balance, 7);
  assert.equal(await database.getSPoints("member-1"), 7);
  await assert.rejects(
    database.awardManualPoints(
      "member-1",
      7,
      "admin-1",
      "Community contribution",
      "interaction-1",
    ),
    /already been processed/,
  );
  assert.equal(await database.getSPoints("member-1"), 7);
});

test("rejects invalid manual awards", async () => {
  const database = createTestDatabase();
  await assert.rejects(
    database.awardManualPoints("member-1", 0, "admin-1", "reason", "tx-1"),
    /positive integer/,
  );
  await assert.rejects(
    database.awardManualPoints("member-1", 1, "admin-1", " ", "tx-2"),
    /reason is required/,
  );
});

test("trims whitespace and accepts an empty About field", () => {
  assert.equal(validateAbout("  Writer  "), "Writer");
  assert.equal(validateAbout("   "), "");
});

test("accepts About text at the maximum length", () => {
  assert.equal(validateAbout("a".repeat(MAX_ABOUT_LENGTH)).length, MAX_ABOUT_LENGTH);
});

test("rejects About text over the Discord option limit", () => {
  assert.throws(
    () => validateAbout("a".repeat(MAX_ABOUT_LENGTH + 1)),
    AboutValidationError,
  );
});

test("validates the additional profile fields", () => {
  assert.equal(validateProfileField("  poetry  ", "Writing interests"), "poetry");
  assert.equal(
    validateProfileField("a".repeat(MAX_PROFILE_FIELD_LENGTH), "Preferred genres").length,
    MAX_PROFILE_FIELD_LENGTH,
  );
  assert.throws(
    () => validateProfileField("a".repeat(MAX_PROFILE_FIELD_LENGTH + 1), "Preferred genres"),
    ProfileFieldValidationError,
  );
});

test("migrates existing SQLite collections into MongoDB", async () => {
  const directory = mkdtempSync(join(tmpdir(), "strophe-migration-"));
  const sqlitePath = join(directory, "legacy.sqlite");
  try {
    const sqlite = new DatabaseSync(sqlitePath);
    sqlite.exec(`
      CREATE TABLE member_profiles (
        user_id TEXT PRIMARY KEY,
        about TEXT NOT NULL,
        writing_interests TEXT NOT NULL,
        preferred_genres TEXT NOT NULL,
        favourite_works TEXT NOT NULL,
        contests_won INTEGER NOT NULL,
        about_manually_edited INTEGER NOT NULL,
        introduction_message_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO member_profiles VALUES (
        'user-1', 'Writer', 'Poetry', 'Literary fiction', 'Book', 2, 1,
        'message-1', 'created', 'updated'
      );
      CREATE TABLE s_points_ledger (
        member_id TEXT, points INTEGER, reward_type TEXT, exchange_id TEXT,
        administrator_id TEXT, reason TEXT, awarded_at TEXT
      );
      INSERT INTO s_points_ledger VALUES (
        'user-1', 7, 'MANUAL_AWARD', 'tx-1', 'admin-1', 'Reason', 'awarded'
      );
      CREATE TABLE embed_polls (
        poll_id TEXT, yes_label TEXT, no_label TEXT, created_at TEXT
      );
      INSERT INTO embed_polls VALUES ('poll-1', 'Yes', 'No', 'created');
      CREATE TABLE embed_poll_votes (poll_id TEXT, member_id TEXT, choice TEXT);
      INSERT INTO embed_poll_votes VALUES ('poll-1', 'user-1', 'yes');
      CREATE TABLE button_actions (
        action_id TEXT, action_type TEXT, role_id TEXT, response_text TEXT,
        next_messages TEXT, created_at TEXT
      );
      INSERT INTO button_actions VALUES (
        'action-1', 'next_public', NULL, NULL, '["First","Second"]', 'created'
      );
      CREATE TABLE button_action_progress (
        action_id TEXT, member_id TEXT, next_index INTEGER
      );
      INSERT INTO button_action_progress VALUES ('action-1', 'user-1', 1);
    `);
    sqlite.close();

    const store = createTestMongoStore();
    await copySqliteToMongoDatabase(sqlitePath, store.database);
    await copySqliteToMongoDatabase(sqlitePath, store.database);

    assert.deepEqual(await store.findOne("member_profiles", { userId: "user-1" }), {
      userId: "user-1",
      about: "Writer",
      writingInterests: "Poetry",
      preferredGenres: "Literary fiction",
      favouriteWorks: "Book",
      contestsWon: 2,
      aboutManuallyEdited: true,
      introductionMessageId: "message-1",
      createdAt: "created",
      updatedAt: "updated",
    });
    assert.equal(
      (await store.findOne("s_points_ledger", { memberId: "user-1" }))?.reason,
      "Reason",
    );
    assert.equal(
      (await store.findOne("embed_poll_votes", { pollId: "poll-1", memberId: "user-1" }))?.choice,
      "yes",
    );
    assert.deepEqual(
      (await store.findOne("button_actions", { actionId: "action-1" }))?.nextMessages,
      ["First", "Second"],
    );
    assert.equal(
      (await store.findOne("button_action_progress", {
        actionId: "action-1",
        memberId: "user-1",
      }))?.nextIndex,
      1,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
