import "dotenv/config";
import { DatabaseSync } from "node:sqlite";
import { Collection, Db, Document, MongoClient } from "mongodb";
import { resolve } from "node:path";

type SqlRow = Record<string, unknown>;

function readTable(database: DatabaseSync, tableName: string): SqlRow[] {
  const table = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name: string } | undefined;
  return table ? database.prepare(`SELECT * FROM ${tableName}`).all() as SqlRow[] : [];
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function integer(value: unknown, fallback = 0): number {
  return typeof value === "number" ? value : fallback;
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

async function upsertRows(
  collection: Collection<Document>,
  rows: SqlRow[],
  keys: string[],
  map: (row: SqlRow) => Document,
): Promise<void> {
  if (rows.length === 0) {
    return;
  }
  await collection.bulkWrite(
    rows.map((row) => {
      const document = map(row);
      const filter = Object.fromEntries(keys.map((key) => [key, document[key]]));
      return {
        updateOne: {
          filter,
          update: { $set: document },
          upsert: true,
        },
      };
    }),
    { ordered: true },
  );
}

export async function copySqliteToMongoDatabase(
  sqlitePath: string,
  database: Db,
): Promise<void> {
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  let profiles: SqlRow[];
  let ledger: SqlRow[];
  let polls: SqlRow[];
  let votes: SqlRow[];
  let actions: SqlRow[];
  let progress: SqlRow[];
  try {
    profiles = readTable(sqlite, "member_profiles");
    ledger = readTable(sqlite, "s_points_ledger");
    polls = readTable(sqlite, "embed_polls");
    votes = readTable(sqlite, "embed_poll_votes");
    actions = readTable(sqlite, "button_actions");
    progress = readTable(sqlite, "button_action_progress");
  } finally {
    sqlite.close();
  }

  await Promise.all([
    database.collection("member_profiles").createIndex({ userId: 1 }, { unique: true }),
    database.collection("s_points_ledger").createIndex(
      { memberId: 1, exchangeId: 1, rewardType: 1 },
      { unique: true },
    ),
    database.collection("embed_polls").createIndex({ pollId: 1 }, { unique: true }),
    database.collection("embed_poll_votes").createIndex(
      { pollId: 1, memberId: 1 },
      { unique: true },
    ),
    database.collection("button_actions").createIndex({ actionId: 1 }, { unique: true }),
    database.collection("button_action_progress").createIndex(
      { actionId: 1, memberId: 1 },
      { unique: true },
    ),
  ]);

  await upsertRows(
    database.collection("member_profiles"),
    profiles,
    ["userId"],
    (row) => ({
      userId: text(row.user_id),
      about: text(row.about),
      writingInterests: text(row.writing_interests),
      preferredGenres: text(row.preferred_genres),
      favouriteWorks: text(row.favourite_works),
      contestsWon: integer(row.contests_won),
      aboutManuallyEdited: integer(row.about_manually_edited) === 1,
      introductionMessageId: nullableText(row.introduction_message_id),
      createdAt: text(row.created_at),
      updatedAt: text(row.updated_at),
    }),
  );
  await upsertRows(
    database.collection("s_points_ledger"),
    ledger,
    ["memberId", "exchangeId", "rewardType"],
    (row) => ({
      memberId: text(row.member_id),
      points: integer(row.points),
      rewardType: text(row.reward_type),
      exchangeId: text(row.exchange_id),
      administratorId: text(row.administrator_id),
      reason: text(row.reason),
      awardedAt: text(row.awarded_at),
    }),
  );
  await upsertRows(
    database.collection("embed_polls"),
    polls,
    ["pollId"],
    (row) => ({
      pollId: text(row.poll_id),
      yesLabel: text(row.yes_label),
      noLabel: text(row.no_label),
      createdAt: text(row.created_at),
    }),
  );
  await upsertRows(
    database.collection("embed_poll_votes"),
    votes,
    ["pollId", "memberId"],
    (row) => ({
      pollId: text(row.poll_id),
      memberId: text(row.member_id),
      choice: text(row.choice),
    }),
  );
  await upsertRows(
    database.collection("button_actions"),
    actions,
    ["actionId"],
    (row) => ({
      actionId: text(row.action_id),
      actionType: text(row.action_type),
      roleId: nullableText(row.role_id),
      responseText: nullableText(row.response_text),
      nextMessages: JSON.parse(text(row.next_messages, "[]")) as string[],
      createdAt: text(row.created_at),
    }),
  );
  await upsertRows(
    database.collection("button_action_progress"),
    progress,
    ["actionId", "memberId"],
    (row) => ({
      actionId: text(row.action_id),
      memberId: text(row.member_id),
      nextIndex: integer(row.next_index),
    }),
  );
}

export async function migrateSqliteToMongo(
  sqlitePath: string,
  uri: string,
  databaseName: string,
): Promise<void> {
  const client = new MongoClient(uri);
  try {
    await client.connect();
    await copySqliteToMongoDatabase(sqlitePath, client.db(databaseName));
  } finally {
    await client.close();
  }
}

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI?.trim();
  const databaseName = process.env.MONGODB_DATABASE?.trim();
  if (!uri || !databaseName) {
    throw new Error("MONGODB_URI and MONGODB_DATABASE are required.");
  }

  const sqlitePath = resolve(
    process.env.SQLITE_PATH?.trim() || "data/strophe.sqlite",
  );
  await migrateSqliteToMongo(sqlitePath, uri, databaseName);
  console.log(`Migrated SQLite data from ${sqlitePath} to MongoDB.`);
}

if (require.main === module) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`SQLite to MongoDB migration failed: ${message}`);
    process.exitCode = 1;
  });
}
