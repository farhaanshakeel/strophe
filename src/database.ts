import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface MemberProfile {
  userId: string;
  about: string;
  writingInterests: string;
  preferredGenres: string;
  favouriteWorks: string;
  contestsWon: number;
  aboutManuallyEdited: boolean;
  introductionMessageId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type EmbedPollChoice = "yes" | "no";

export interface EmbedPollResult {
  yesLabel: string;
  noLabel: string;
  yes: number;
  no: number;
  changed: boolean;
  previousChoice: EmbedPollChoice | null;
}

export type ButtonActionType =
  | "style"
  | "role"
  | "verify"
  | "reply"
  | "confirm"
  | "next_public"
  | "next_private";

export interface ButtonActionDefinition {
  actionId: string;
  actionType: ButtonActionType;
  roleId?: string;
  responseText?: string;
  nextMessages?: string[];
}

export interface StoredButtonAction {
  actionId: string;
  actionType: ButtonActionType;
  roleId: string | null;
  responseText: string | null;
  nextMessages: string[];
}

function parseButtonMessages(value: string | null): string[] {
  if (!value) {
    return [];
  }
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || parsed.some((message) => typeof message !== "string")) {
    throw new Error("Stored button messages are invalid.");
  }
  return parsed;
}

export type LiteraryTag = "WRITER" | "POET" | "BOTH" | "UNCLASSIFIED";

interface ProfileRow {
  user_id: string;
  about: string;
  writing_interests: string;
  preferred_genres: string;
  favourite_works: string;
  contests_won: number;
  about_manually_edited: number;
  introduction_message_id: string | null;
  created_at: string;
  updated_at: string;
}

export const DEFAULT_DATABASE_PATH = resolve(process.cwd(), "data", "strophe.sqlite");
export const MAX_PROFILE_FIELD_LENGTH = 1024;
export const MAX_ABOUT_LENGTH = MAX_PROFILE_FIELD_LENGTH;
export const MAX_CONTESTS_WON = 2_147_483_647;

export class ProfileFieldValidationError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ProfileFieldValidationError";
  }
}

export class AboutValidationError extends ProfileFieldValidationError {
  public constructor(message: string) {
    super(message);
    this.name = "AboutValidationError";
  }
}

export function validateAbout(about: string): string {
  const trimmed = about.trim();

  if (trimmed.length > MAX_PROFILE_FIELD_LENGTH) {
    throw new AboutValidationError(
      `About text must be ${MAX_PROFILE_FIELD_LENGTH} characters or fewer.`,
    );
  }

  return trimmed;
}

export function validateProfileField(value: string, fieldName: string): string {
  const trimmed = value.trim();

  if (trimmed.length > MAX_PROFILE_FIELD_LENGTH) {
    throw new ProfileFieldValidationError(
      `${fieldName} must be ${MAX_PROFILE_FIELD_LENGTH} characters or fewer.`,
    );
  }

  return trimmed;
}

function mapProfile(row: ProfileRow): MemberProfile {
  return {
    userId: row.user_id,
    about: row.about,
    writingInterests: row.writing_interests,
    preferredGenres: row.preferred_genres,
    favouriteWorks: row.favourite_works,
    contestsWon: row.contests_won,
    aboutManuallyEdited: row.about_manually_edited === 1,
    introductionMessageId: row.introduction_message_id,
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
        writing_interests TEXT NOT NULL DEFAULT '',
        preferred_genres TEXT NOT NULL DEFAULT '',
        favourite_works TEXT NOT NULL DEFAULT '',
        contests_won INTEGER NOT NULL DEFAULT 0 CHECK (contests_won BETWEEN 0 AND 2147483647),
        about_manually_edited INTEGER NOT NULL DEFAULT 0,
        literary_tag TEXT NOT NULL DEFAULT 'UNCLASSIFIED',
        introduction_message_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT
    `);

    const columns = this.database
      .prepare("PRAGMA table_info(member_profiles)")
      .all() as Array<{ name: string }>;
    const columnNames = new Set(columns.map((column) => column.name));

    if (!columnNames.has("writing_interests")) {
      this.database.exec(
        "ALTER TABLE member_profiles ADD COLUMN writing_interests TEXT NOT NULL DEFAULT ''",
      );
    }

    if (!columnNames.has("preferred_genres")) {
      this.database.exec(
        "ALTER TABLE member_profiles ADD COLUMN preferred_genres TEXT NOT NULL DEFAULT ''",
      );
    }

    if (!columnNames.has("favourite_works")) {
      this.database.exec(
        "ALTER TABLE member_profiles ADD COLUMN favourite_works TEXT NOT NULL DEFAULT ''",
      );
    }

    if (!columnNames.has("contests_won")) {
      this.database.exec(
        "ALTER TABLE member_profiles ADD COLUMN contests_won INTEGER NOT NULL DEFAULT 0 CHECK (contests_won BETWEEN 0 AND 2147483647)",
      );
    }

    if (!columnNames.has("about_manually_edited")) {
      this.database.exec(
        "ALTER TABLE member_profiles ADD COLUMN about_manually_edited INTEGER NOT NULL DEFAULT 0",
      );
    }

    if (!columnNames.has("literary_tag")) {
      this.database.exec(
        "ALTER TABLE member_profiles ADD COLUMN literary_tag TEXT NOT NULL DEFAULT 'UNCLASSIFIED'",
      );
    }

    if (!columnNames.has("introduction_message_id")) {
      this.database.exec(
        "ALTER TABLE member_profiles ADD COLUMN introduction_message_id TEXT",
      );
    }

    this.database.exec(`
      CREATE TABLE IF NOT EXISTS s_points_ledger (
        id INTEGER PRIMARY KEY,
        member_id TEXT NOT NULL,
        points INTEGER NOT NULL CHECK (points > 0),
        reward_type TEXT NOT NULL,
        exchange_id TEXT NOT NULL,
        administrator_id TEXT NOT NULL DEFAULT '',
        reason TEXT NOT NULL DEFAULT '',
        awarded_at TEXT NOT NULL,
        UNIQUE (member_id, exchange_id, reward_type)
      ) STRICT
    `);
    const ledgerColumns = this.database
      .prepare("PRAGMA table_info(s_points_ledger)")
      .all() as Array<{ name: string }>;
    const ledgerColumnNames = new Set(ledgerColumns.map((column) => column.name));
    if (!ledgerColumnNames.has("administrator_id")) {
      this.database.exec(
        "ALTER TABLE s_points_ledger ADD COLUMN administrator_id TEXT NOT NULL DEFAULT ''",
      );
    }
    if (!ledgerColumnNames.has("reason")) {
      this.database.exec(
        "ALTER TABLE s_points_ledger ADD COLUMN reason TEXT NOT NULL DEFAULT ''",
      );
    }

    this.database.exec(`
      CREATE TABLE IF NOT EXISTS embed_polls (
        poll_id TEXT PRIMARY KEY NOT NULL,
        yes_label TEXT NOT NULL,
        no_label TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS embed_poll_votes (
        poll_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        choice TEXT NOT NULL CHECK (choice IN ('yes', 'no')),
        PRIMARY KEY (poll_id, member_id)
      ) STRICT
    `);

    this.database.exec(`
      CREATE TABLE IF NOT EXISTS button_actions (
        action_id TEXT PRIMARY KEY NOT NULL,
        action_type TEXT NOT NULL CHECK (action_type IN (
          'style', 'role', 'verify', 'reply', 'confirm', 'next_public', 'next_private'
        )),
        role_id TEXT,
        response_text TEXT,
        next_messages TEXT,
        created_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS button_action_progress (
        action_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        next_index INTEGER NOT NULL CHECK (next_index >= 0),
        PRIMARY KEY (action_id, member_id)
      ) STRICT
    `);
  }

  public createProfile(userId: string): MemberProfile {
    const now = new Date().toISOString();
    this.database
      .prepare(
        `INSERT INTO member_profiles
          (user_id, about, writing_interests, preferred_genres, favourite_works, contests_won,
           about_manually_edited, literary_tag,
           introduction_message_id, created_at, updated_at)
          VALUES (?, '', '', '', '', 0, 0, 'UNCLASSIFIED', NULL, ?, ?)`,
      )
      .run(userId, now, now);

    return this.getProfile(userId)!;
  }

  public getProfile(userId: string): MemberProfile | null {
    const row = this.database
      .prepare(
        `SELECT user_id, about, writing_interests, preferred_genres, favourite_works,
                contests_won,
                about_manually_edited,
                literary_tag, introduction_message_id, created_at, updated_at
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
         SET about = ?, about_manually_edited = 1, updated_at = ?
         WHERE user_id = ?`,
      )
      .run(validatedAbout, now, userId);

    if (result.changes === 0) {
      throw new Error("Cannot update a profile that does not exist.");
    }

    return this.getProfile(userId)!;
  }

  public updateWritingInterests(userId: string, interests: string): MemberProfile {
    return this.updateField(
      userId,
      "writing_interests",
      validateProfileField(interests, "Writing interests"),
    );
  }

  public updatePreferredGenres(userId: string, genres: string): MemberProfile {
    return this.updateField(
      userId,
      "preferred_genres",
      validateProfileField(genres, "Preferred genres"),
    );
  }

  public addContestsWon(userId: string, amount: number): MemberProfile {
    if (
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      amount > MAX_CONTESTS_WON
    ) {
      throw new ProfileFieldValidationError(
        `Contest wins to add must be a whole number between 1 and ${MAX_CONTESTS_WON}.`,
      );
    }

    const now = new Date().toISOString();
    const result = this.database
      .prepare(
        `UPDATE member_profiles
         SET contests_won = contests_won + ?, updated_at = ?
         WHERE user_id = ? AND contests_won <= ?`,
      )
      .run(amount, now, userId, MAX_CONTESTS_WON - amount);

    if (result.changes === 0) {
      if (!this.getProfile(userId)) {
        throw new Error("Cannot update a profile that does not exist.");
      }
      throw new ProfileFieldValidationError(
        `Contest wins cannot exceed ${MAX_CONTESTS_WON}.`,
      );
    }

    return this.getProfile(userId)!;
  }

  public createEmbedPoll(
    pollId: string,
    yesLabel: string,
    noLabel: string,
  ): void {
    if (!pollId.trim() || !yesLabel.trim() || !noLabel.trim()) {
      throw new Error("A poll ID and both poll labels are required.");
    }

    this.database
      .prepare(
        `INSERT INTO embed_polls (poll_id, yes_label, no_label, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(pollId, yesLabel, noLabel, new Date().toISOString());
  }

  public deleteEmbedPoll(pollId: string): void {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database.prepare("DELETE FROM embed_poll_votes WHERE poll_id = ?").run(pollId);
      this.database.prepare("DELETE FROM embed_polls WHERE poll_id = ?").run(pollId);
      this.database.exec("COMMIT");
    } catch (error: unknown) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  public recordEmbedPollVote(
    pollId: string,
    memberId: string,
    choice: EmbedPollChoice,
  ): EmbedPollResult {
    if (!pollId.trim() || !memberId.trim() || (choice !== "yes" && choice !== "no")) {
      throw new Error("A valid poll, member, and vote are required.");
    }

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const poll = this.database
        .prepare("SELECT yes_label, no_label FROM embed_polls WHERE poll_id = ?")
        .get(pollId) as { yes_label: string; no_label: string } | undefined;
      if (!poll) {
        throw new Error("This poll is no longer available.");
      }

      const previous = this.database
        .prepare("SELECT choice FROM embed_poll_votes WHERE poll_id = ? AND member_id = ?")
        .get(pollId, memberId) as { choice: EmbedPollChoice } | undefined;
      const changed = previous?.choice !== choice;
      if (changed) {
        this.database
          .prepare(
            `INSERT INTO embed_poll_votes (poll_id, member_id, choice)
             VALUES (?, ?, ?)
             ON CONFLICT (poll_id, member_id) DO UPDATE SET choice = excluded.choice`,
          )
          .run(pollId, memberId, choice);
      }

      const counts = this.database
        .prepare(
          `SELECT
             SUM(CASE WHEN choice = 'yes' THEN 1 ELSE 0 END) AS yes,
             SUM(CASE WHEN choice = 'no' THEN 1 ELSE 0 END) AS no
           FROM embed_poll_votes
           WHERE poll_id = ?`,
        )
        .get(pollId) as { yes: number | null; no: number | null };
      this.database.exec("COMMIT");

      return {
        yesLabel: poll.yes_label,
        noLabel: poll.no_label,
        yes: Number(counts.yes ?? 0),
        no: Number(counts.no ?? 0),
        changed,
        previousChoice: previous?.choice ?? null,
      };
    } catch (error: unknown) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  public createButtonActions(actions: readonly ButtonActionDefinition[]): void {
    if (actions.length === 0) {
      return;
    }

    for (const action of actions) {
      if (!action.actionId.trim()) {
        throw new Error("Every button action must have an ID.");
      }
      if (
        (action.actionType === "role" || action.actionType === "verify") &&
        !action.roleId?.trim()
      ) {
        throw new Error("Role button actions must include a role ID.");
      }
      if (action.actionType === "reply" && !action.responseText?.trim()) {
        throw new Error("Private reply button actions must include a response.");
      }
      if (
        (action.actionType === "next_public" || action.actionType === "next_private") &&
        (!action.nextMessages?.length ||
          action.nextMessages.length > 25 ||
          action.nextMessages.some((message) => !message.trim() || message.length > 2000))
      ) {
        throw new Error("Next-response button actions must include messages.");
      }
    }

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const insert = this.database.prepare(
        `INSERT INTO button_actions
          (action_id, action_type, role_id, response_text, next_messages, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      const createdAt = new Date().toISOString();
      for (const action of actions) {
        insert.run(
          action.actionId,
          action.actionType,
          action.roleId ?? null,
          action.responseText ?? null,
          action.nextMessages ? JSON.stringify(action.nextMessages) : null,
          createdAt,
        );
      }
      this.database.exec("COMMIT");
    } catch (error: unknown) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  public getButtonAction(actionId: string): StoredButtonAction | null {
    const row = this.database
      .prepare(
        `SELECT action_id, action_type, role_id, response_text, next_messages
         FROM button_actions
         WHERE action_id = ?`,
      )
      .get(actionId) as {
        action_id: string;
        action_type: ButtonActionType;
        role_id: string | null;
        response_text: string | null;
        next_messages: string | null;
      } | undefined;

    if (!row) {
      return null;
    }

    return {
      actionId: row.action_id,
      actionType: row.action_type,
      roleId: row.role_id,
      responseText: row.response_text,
      nextMessages: parseButtonMessages(row.next_messages),
    };
  }

  public advanceButtonSequence(actionId: string, memberId: string): string | null {
    if (!actionId.trim() || !memberId.trim()) {
      throw new Error("A button action and member are required.");
    }

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const action = this.getButtonAction(actionId);
      if (
        !action ||
        (action.actionType !== "next_public" && action.actionType !== "next_private")
      ) {
        throw new Error("This next-response button is no longer available.");
      }

      const row = this.database
        .prepare(
          `SELECT next_index FROM button_action_progress
           WHERE action_id = ? AND member_id = ?`,
        )
        .get(actionId, memberId) as { next_index: number } | undefined;
      const nextIndex = row?.next_index ?? 0;
      if (nextIndex >= action.nextMessages.length) {
        this.database.exec("COMMIT");
        return null;
      }

      if (row) {
        this.database
          .prepare(
            `UPDATE button_action_progress SET next_index = ?
             WHERE action_id = ? AND member_id = ?`,
          )
          .run(nextIndex + 1, actionId, memberId);
      } else {
        this.database
          .prepare(
            `INSERT INTO button_action_progress (action_id, member_id, next_index)
             VALUES (?, ?, ?)`,
          )
          .run(actionId, memberId, 1);
      }
      this.database.exec("COMMIT");
      return action.nextMessages[nextIndex] ?? null;
    } catch (error: unknown) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  public deleteButtonActions(actionIds: readonly string[]): void {
    if (actionIds.length === 0) {
      return;
    }

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const deleteProgress = this.database.prepare(
        "DELETE FROM button_action_progress WHERE action_id = ?",
      );
      const deleteAction = this.database.prepare(
        "DELETE FROM button_actions WHERE action_id = ?",
      );
      for (const actionId of actionIds) {
        deleteProgress.run(actionId);
        deleteAction.run(actionId);
      }
      this.database.exec("COMMIT");
    } catch (error: unknown) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  public updateFromIntroduction(
    userId: string,
    about: string | null,
    introductionMessageId: string,
    preserveAbout = false,
    writingInterests: string | null = null,
    preferredGenres: string | null = null,
    favouriteWorks: string | null = null,
  ): MemberProfile {
    const validatedAbout = about === null ? "" : validateAbout(about);
    const now = new Date().toISOString();
    const result = this.database
      .prepare(
        `UPDATE member_profiles
         SET about = CASE WHEN ? OR about_manually_edited = 1 THEN about ELSE ? END,
             writing_interests = CASE
               WHEN writing_interests <> '' OR ? IS NULL THEN writing_interests
               ELSE ? END,
             preferred_genres = CASE
               WHEN preferred_genres <> '' OR ? IS NULL THEN preferred_genres
               ELSE ? END,
             favourite_works = CASE
               WHEN favourite_works <> '' OR ? IS NULL THEN favourite_works
               ELSE ? END,
             introduction_message_id = ?, updated_at = ?
         WHERE user_id = ?`,
      )
      .run(
        preserveAbout ? 1 : 0,
        validatedAbout,
        writingInterests,
        writingInterests,
        preferredGenres,
        preferredGenres,
        favouriteWorks,
        favouriteWorks,
        introductionMessageId,
        now,
        userId,
      );

    if (result.changes === 0) {
      throw new Error("Cannot update a profile that does not exist.");
    }

    return this.getProfile(userId)!;
  }

  private updateField(
    userId: string,
    field: "about" | "writing_interests" | "preferred_genres",
    value: string,
  ): MemberProfile {
    const now = new Date().toISOString();
    const result = this.database
      .prepare(
        `UPDATE member_profiles SET ${field} = ?, updated_at = ?
         WHERE user_id = ?`,
      )
      .run(value, now, userId);

    if (result.changes === 0) {
      throw new Error("Cannot update a profile that does not exist.");
    }

    return this.getProfile(userId)!;
  }

    public getSPoints(userId: string): number {
      const row = this.database
        .prepare("SELECT COALESCE(SUM(points), 0) AS total FROM s_points_ledger WHERE member_id = ?")
        .get(userId) as { total: number };
      return row.total;
    }

    public awardApprovedFeedbackExchange(
      exchangeId: string,
      providerId: string,
      recipientId: string,
    ): void {
      if (!exchangeId.trim()) {
        throw new Error("An approved feedback exchange must have an ID.");
      }
      if (!providerId.trim() || !recipientId.trim()) {
        throw new Error("Feedback participants must have IDs.");
      }
      if (providerId === recipientId) {
        throw new Error("Feedback provider and recipient must be different members.");
      }

      const awardedAt = new Date().toISOString();
      this.database.exec("BEGIN IMMEDIATE");
      try {
        const award = this.database.prepare(
          `INSERT OR IGNORE INTO s_points_ledger
            (member_id, points, reward_type, exchange_id, administrator_id, reason, awarded_at)
           VALUES (?, ?, ?, ?, '', '', ?)`,
        );
        award.run(providerId, 3, "APPROVED_FEEDBACK_PROVIDER", exchangeId, awardedAt);
        award.run(recipientId, 1, "APPROVED_FEEDBACK_RECIPIENT", exchangeId, awardedAt);
        this.database.exec("COMMIT");
      } catch (error: unknown) {
        this.database.exec("ROLLBACK");
        throw error;
      }
    }

  public awardManualPoints(
    memberId: string,
    amount: number,
    administratorId: string,
    reason: string,
    transactionId: string,
  ): number {
    if (!memberId.trim() || !administratorId.trim()) {
      throw new Error("A member and administrator are required.");
    }
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error("S Points amount must be a positive integer.");
    }
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      throw new Error("A reason is required for a manual S Points award.");
    }
    if (!transactionId.trim()) {
      throw new Error("A unique transaction ID is required.");
    }

    const awardedAt = new Date().toISOString();
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = this.database
        .prepare(
          `INSERT OR IGNORE INTO s_points_ledger
            (member_id, points, reward_type, exchange_id, administrator_id, reason, awarded_at)
           VALUES (?, ?, 'MANUAL_AWARD', ?, ?, ?, ?)`,
        )
        .run(memberId, amount, transactionId, administratorId, trimmedReason, awardedAt);

      if (result.changes === 0) {
        throw new Error("This S Points award has already been processed.");
      }

      this.database.exec("COMMIT");
    } catch (error: unknown) {
      this.database.exec("ROLLBACK");
      throw error;
    }

    return this.getSPoints(memberId);
  }

  public close(): void {
    this.database.close();
  }
}
