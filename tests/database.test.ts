import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  AboutValidationError,
  MAX_ABOUT_LENGTH,
  MAX_PROFILE_FIELD_LENGTH,
  ProfileDatabase,
  ProfileFieldValidationError,
  validateAbout,
  validateProfileField,
} from "../src/database";

function withDatabase(callback: (path: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), "strophe-"));
  const path = join(directory, "profiles.sqlite");

  try {
    callback(path);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("creates and retrieves a profile with empty about text", () => {
  withDatabase((path) => {
    const database = new ProfileDatabase(path);
    const profile = database.getOrCreateProfile("user-1");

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
    assert.deepEqual(database.getProfile("user-1"), profile);
    database.close();
  });

  test("migrates existing profiles without losing their About text", () => {
    withDatabase((path) => {
      const legacyDatabase = new DatabaseSync(path);
      legacyDatabase.exec(`
        CREATE TABLE member_profiles (
          user_id TEXT PRIMARY KEY NOT NULL,
          about TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        ) STRICT
      `);
      legacyDatabase
        .prepare(
          `INSERT INTO member_profiles (user_id, about, created_at, updated_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run("user-1", "A legacy introduction", "2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z");
      legacyDatabase.close();

      const database = new ProfileDatabase(path);
      assert.deepEqual(database.getProfile("user-1"), {
        userId: "user-1",
        about: "A legacy introduction",
        writingInterests: "",
        preferredGenres: "",
        favouriteWorks: "",
        contestsWon: 0,
        aboutManuallyEdited: false,
        introductionMessageId: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
      });
      database.close();
    });
  });
});

test("rejects duplicate profile creation", () => {
  withDatabase((path) => {
    const database = new ProfileDatabase(path);
    database.createProfile("user-1");

    assert.throws(() => database.createProfile("user-1"));
    database.close();
  });
});

test("updates and persists the about field", () => {
  withDatabase((path) => {
    const database = new ProfileDatabase(path);
    database.createProfile("user-1");
    const updated = database.updateAbout("user-1", " Writer ");
    database.close();

    const reopened = new ProfileDatabase(path);
    assert.equal(reopened.getProfile("user-1")?.about, "Writer");
    assert.ok(new Date(updated.updatedAt) >= new Date(updated.createdAt));
    reopened.close();
  });

  test("preserves a manually edited About field during introduction updates", () => {
    withDatabase((path) => {
      const database = new ProfileDatabase(path);
      database.createProfile("user-1");
      database.updateAbout("user-1", "My chosen introduction");
      database.updateFromIntroduction(
        "user-1",
        "Automatically extracted introduction",
        "message-1",
      );

      assert.equal(database.getProfile("user-1")?.about, "My chosen introduction");
      database.close();
    });
  });

  test("updates and persists writing interests and preferred genres", () => {
    withDatabase((path) => {
      const database = new ProfileDatabase(path);
      database.createProfile("user-1");

      database.updateWritingInterests("user-1", "  Poetry and form  ");
      database.updatePreferredGenres("user-1", "  Literary fiction  ");

      assert.deepEqual(database.getProfile("user-1"), {
        userId: "user-1",
        about: "",
        writingInterests: "Poetry and form",
        preferredGenres: "Literary fiction",
        favouriteWorks: "",
        contestsWon: 0,
        aboutManuallyEdited: false,
        introductionMessageId: null,
        createdAt: database.getProfile("user-1")!.createdAt,
        updatedAt: database.getProfile("user-1")!.updatedAt,
      });
      database.close();
    });
  });
});

test("adds and persists contest wins without exceeding the maximum", () => {
  withDatabase((path) => {
    const database = new ProfileDatabase(path);
    database.createProfile("user-1");

    assert.equal(database.addContestsWon("user-1", 3).contestsWon, 3);
    assert.throws(() => database.addContestsWon("user-1", 0), /between 1 and/);
    assert.throws(() => database.addContestsWon("user-1", 2_147_483_647), /cannot exceed/);
    assert.equal(database.getProfile("user-1")?.contestsWon, 3);
    database.close();

    const reopened = new ProfileDatabase(path);
    assert.equal(reopened.getProfile("user-1")?.contestsWon, 3);
    reopened.close();
  });
});

test("records one poll vote per member and allows changing a vote", () => {
  withDatabase((path) => {
    const database = new ProfileDatabase(path);
    database.createEmbedPoll("poll-1", "Absolutely", "No thanks");

    assert.deepEqual(database.recordEmbedPollVote("poll-1", "member-1", "yes"), {
      yesLabel: "Absolutely",
      noLabel: "No thanks",
      yes: 1,
      no: 0,
      changed: true,
      previousChoice: null,
    });
    assert.equal(
      database.recordEmbedPollVote("poll-1", "member-1", "yes").changed,
      false,
    );
    assert.deepEqual(database.recordEmbedPollVote("poll-1", "member-1", "no"), {
      yesLabel: "Absolutely",
      noLabel: "No thanks",
      yes: 0,
      no: 1,
      changed: true,
      previousChoice: "yes",
    });
    database.close();

    const reopened = new ProfileDatabase(path);
    assert.deepEqual(reopened.recordEmbedPollVote("poll-1", "member-2", "yes"), {
      yesLabel: "Absolutely",
      noLabel: "No thanks",
      yes: 1,
      no: 1,
      changed: true,
      previousChoice: null,
    });
    reopened.close();
  });
});

test("persists button actions and advances next-message sequences per member", () => {
  withDatabase((path) => {
    const database = new ProfileDatabase(path);
    database.createButtonActions([
      {
        actionId: "next-action",
        actionType: "next_public",
        nextMessages: ["First response", "Second response"],
      },
    ]);

    assert.equal(database.getButtonAction("next-action")?.actionType, "next_public");
    assert.equal(database.advanceButtonSequence("next-action", "member-1"), "First response");
    assert.equal(database.advanceButtonSequence("next-action", "member-1"), "Second response");
    assert.equal(database.advanceButtonSequence("next-action", "member-1"), null);
    assert.equal(database.advanceButtonSequence("next-action", "member-2"), "First response");
    database.close();

    const reopened = new ProfileDatabase(path);
    assert.equal(reopened.getButtonAction("next-action")?.nextMessages.length, 2);
    assert.equal(reopened.advanceButtonSequence("next-action", "member-1"), null);
    assert.equal(reopened.advanceButtonSequence("next-action", "member-2"), "Second response");
    reopened.deleteButtonActions(["next-action"]);
    assert.equal(reopened.getButtonAction("next-action"), null);
    reopened.close();
  });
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

test("awards approved feedback points atomically and only once", () => {
  withDatabase((path) => {
    const database = new ProfileDatabase(path);

    database.awardApprovedFeedbackExchange("exchange-1", "provider", "recipient");
    database.awardApprovedFeedbackExchange("exchange-1", "provider", "recipient");

    assert.equal(database.getSPoints("provider"), 3);
    assert.equal(database.getSPoints("recipient"), 1);
    assert.equal(database.getSPoints("other"), 0);
    database.close();
  });
});

test("rejects feedback exchanges with the same provider and recipient", () => {
  withDatabase((path) => {
    const database = new ProfileDatabase(path);
    assert.throws(() =>
      database.awardApprovedFeedbackExchange("exchange-1", "same-user", "same-user"),
    );
    assert.equal(database.getSPoints("same-user"), 0);
    database.close();
  });
});

test("records manual awards in the ledger and prevents duplicate transactions", () => {
  withDatabase((path) => {
    const database = new ProfileDatabase(path);
    const balance = database.awardManualPoints(
      "member-1",
      7,
      "admin-1",
      "Community contribution",
      "interaction-1",
    );

    assert.equal(balance, 7);
    assert.equal(database.getSPoints("member-1"), 7);
    assert.throws(() =>
      database.awardManualPoints(
        "member-1",
        7,
        "admin-1",
        "Community contribution",
        "interaction-1",
      ),
      /already been processed/,
    );
    assert.equal(database.getSPoints("member-1"), 7);
    database.close();
  });
});

test("rejects invalid manual awards", () => {
  withDatabase((path) => {
    const database = new ProfileDatabase(path);
    assert.throws(
      () => database.awardManualPoints("member-1", 0, "admin-1", "reason", "tx-1"),
      /positive integer/,
    );
    assert.throws(
      () => database.awardManualPoints("member-1", 1, "admin-1", " ", "tx-2"),
      /reason is required/,
    );
    database.close();
  });
});
