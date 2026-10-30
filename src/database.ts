import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface MemberProfile {
  userId: string;
  about: string;
  createdAt: string;
  updatedAt: string;
}

interface ProfileRow {
  user_id: string;
  about: string;
  created_at: string;
  updated_at: string;
}

export const DEFAULT_DATABASE_PATH = resolve(process.cwd(), "data", "strophe.sqlite");
export const MAX_ABOUT_LENGTH = 1024;

export class AboutValidationError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "AboutValidationError";
  }
}

export function validateAbout(about: string): string {
  const trimmed = about.trim();

  if (trimmed.length > MAX_ABOUT_LENGTH) {
    throw new AboutValidationError(
      `About text must be ${MAX_ABOUT_LENGTH} characters or fewer.`,
    );
  }

  return trimmed;
}

function mapProfile(row: ProfileRow): MemberProfile {
  return {
    userId: row.user_id,
    about: row.about,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class ProfileDatabase {
  private readonly database: DatabaseSync;

  public constructor(databasePath: string = DEFAULT_DATABASE_PATH) {
    mkdirSync(dirname(databasePath), { recursive: true });
    this.database = new DatabaseSync(databasePath);
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS member_profiles (
        user_id TEXT PRIMARY KEY NOT NULL,
        about TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT
    `);
  }

  public createProfile(userId: string): MemberProfile {
    const now = new Date().toISOString();
    this.database
      .prepare(
        `INSERT INTO member_profiles (user_id, about, created_at, updated_at)
         VALUES (?, '', ?, ?)`,
      )
      .run(userId, now, now);

    return this.getProfile(userId)!;
  }

  public getProfile(userId: string): MemberProfile | null {
    const row = this.database
      .prepare(
        `SELECT user_id, about, created_at, updated_at
         FROM member_profiles
         WHERE user_id = ?`,
      )
      .get(userId) as ProfileRow | undefined;

    return row ? mapProfile(row) : null;
  }

  public getOrCreateProfile(userId: string): MemberProfile {
    const existing = this.getProfile(userId);
    return existing ?? this.createProfile(userId);
  }

  public updateAbout(userId: string, about: string): MemberProfile {
    const validatedAbout = validateAbout(about);
    const now = new Date().toISOString();
    const result = this.database
      .prepare(
        `UPDATE member_profiles
         SET about = ?, updated_at = ?
         WHERE user_id = ?`,
      )
      .run(validatedAbout, now, userId);

    if (result.changes === 0) {
      throw new Error("Cannot update a profile that does not exist.");
    }

    return this.getProfile(userId)!;
  }

  public close(): void {
    this.database.close();
  }
}
