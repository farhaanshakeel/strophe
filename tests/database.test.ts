import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ProfileDatabase, validateAbout } from "../src/database";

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
    assert.ok(profile.createdAt);
    assert.equal(profile.createdAt, profile.updatedAt);
    assert.deepEqual(database.getProfile("user-1"), profile);
    database.close();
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
});

test("rejects about text over the Discord option limit", () => {
  assert.throws(() => validateAbout("a".repeat(1025)), /1024 characters or fewer/);
});
