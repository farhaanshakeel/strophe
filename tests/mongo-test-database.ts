import { Db } from "mongodb";
import { ProfileDatabase } from "../src/database";

type TestDocument = Record<string, unknown>;
type TestFilter = Record<string, unknown>;
type TestUpdate = {
  $set?: TestDocument;
  $setOnInsert?: TestDocument;
  $inc?: Record<string, number>;
};

class MemoryCollection {
  private readonly documents: TestDocument[] = [];
  private readonly uniqueKeys: string[][];

  public constructor(name: string) {
    this.uniqueKeys = {
      member_profiles: [["userId"]],
      s_points_ledger: [["memberId", "exchangeId", "rewardType"]],
      embed_polls: [["pollId"]],
      embed_poll_votes: [["pollId", "memberId"]],
      button_actions: [["actionId"]],
      button_action_progress: [["actionId", "memberId"]],
    }[name] ?? [];
  }

  public async createIndex(): Promise<void> {}

  public async insertOne(document: TestDocument): Promise<void> {
    this.assertUnique(document);
    this.documents.push(structuredClone(document));
  }

  public async insertMany(documents: TestDocument[]): Promise<void> {
    for (const document of documents) {
      await this.insertOne(document);
    }
  }

  public async findOne(filter: TestFilter): Promise<TestDocument | null> {
    const document = this.documents.find((item) => this.matches(item, filter));
    return document ? structuredClone(document) : null;
  }

  public async findOneAndUpdate(
    filter: TestFilter,
    update: TestUpdate,
    options: { upsert?: boolean; returnDocument?: "before" | "after" } = {},
  ): Promise<TestDocument | null> {
    const document = this.documents.find((item) => this.matches(item, filter));
    if (!document) {
      if (!options.upsert) {
        return null;
      }
      const created: TestDocument = {};
      for (const [key, value] of Object.entries(filter)) {
        if (!value || typeof value !== "object") {
          created[key] = value;
        }
      }
      this.apply(created, update, true);
      await this.insertOne(created);
      return options.returnDocument === "after" ? structuredClone(created) : null;
    }

    const before = structuredClone(document);
    this.apply(document, update, false);
    return options.returnDocument === "after"
      ? structuredClone(document)
      : before;
  }

  public async deleteMany(filter: TestFilter): Promise<void> {
    this.removeMatching(filter);
  }

  public async deleteOne(filter: TestFilter): Promise<void> {
    const index = this.documents.findIndex((item) => this.matches(item, filter));
    if (index >= 0) {
      this.documents.splice(index, 1);
    }
  }

  public async countDocuments(filter: TestFilter): Promise<number> {
    return this.documents.filter((item) => this.matches(item, filter)).length;
  }

  public aggregate(pipeline: TestDocument[]): { toArray: () => Promise<TestDocument[]> } {
    const match = pipeline.find((stage) => "$match" in stage)?.$match as TestFilter | undefined;
    const selected = this.documents.filter((item) => !match || this.matches(item, match));
    const total = selected.reduce(
      (sum, item) => sum + (typeof item.points === "number" ? item.points : 0),
      0,
    );
    return { toArray: async () => selected.length ? [{ total }] : [] };
  }

  public async bulkWrite(
    operations: Array<{
      updateOne: { filter: TestFilter; update: TestUpdate; upsert?: boolean };
    }>,
  ): Promise<void> {
    for (const operation of operations) {
      const { filter, update, upsert } = operation.updateOne;
      await this.findOneAndUpdate(filter, update, { upsert, returnDocument: "after" });
    }
  }

  private removeMatching(filter: TestFilter): void {
    for (let index = this.documents.length - 1; index >= 0; index -= 1) {
      const document = this.documents[index];
      if (document && this.matches(document, filter)) {
        this.documents.splice(index, 1);
      }
    }
  }

  private matches(document: TestDocument, filter: TestFilter): boolean {
    return Object.entries(filter).every(([key, expected]) => {
      const actual = document[key];
      if (expected && typeof expected === "object") {
        const conditions = expected as Record<string, unknown>;
        if ("$lt" in conditions) return typeof actual === "number" && actual < Number(conditions.$lt);
        if ("$lte" in conditions) return typeof actual === "number" && actual <= Number(conditions.$lte);
        if ("$in" in conditions) return (conditions.$in as unknown[]).includes(actual);
        return false;
      }
      return actual === expected;
    });
  }

  private apply(document: TestDocument, update: TestUpdate, inserting: boolean): void {
    if (inserting && update.$setOnInsert) {
      Object.assign(document, update.$setOnInsert);
    }
    if (update.$set) {
      Object.assign(document, update.$set);
    }
    if (update.$inc) {
      for (const [key, amount] of Object.entries(update.$inc)) {
        const current = typeof document[key] === "number" ? document[key] as number : 0;
        document[key] = current + amount;
      }
    }
  }

  private assertUnique(document: TestDocument): void {
    for (const keys of this.uniqueKeys) {
      if (this.documents.some((existing) => keys.every((key) => existing[key] === document[key]))) {
        const error = new Error("Duplicate key") as Error & { code: number };
        error.code = 11000;
        throw error;
      }
    }
  }
}

class MemoryDatabase {
  private readonly collections = new Map<string, MemoryCollection>();

  public collection(name: string): MemoryCollection {
    let collection = this.collections.get(name);
    if (!collection) {
      collection = new MemoryCollection(name);
      this.collections.set(name, collection);
    }
    return collection;
  }
}

export function createTestMongoStore(): {
  database: Db;
  findOne: (collection: string, filter: TestFilter) => Promise<TestDocument | null>;
} {
  const memoryDatabase = new MemoryDatabase();
  return {
    database: memoryDatabase as unknown as Db,
    findOne: (collection, filter) => memoryDatabase.collection(collection).findOne(filter),
  };
}

export function createTestDatabase(): ProfileDatabase {
  return new ProfileDatabase(createTestMongoStore().database);
}
