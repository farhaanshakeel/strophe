import {
  Collection,
  Db,
  MongoClient,
  WithId,
} from "mongodb";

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

export type LiteraryTag = "WRITER" | "POET" | "BOTH" | "UNCLASSIFIED";

interface ProfileDocument {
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

interface PollDocument {
  pollId: string;
  yesLabel: string;
  noLabel: string;
  createdAt: string;
}

interface PollVoteDocument {
  pollId: string;
  memberId: string;
  choice: EmbedPollChoice;
}

interface ButtonActionDocument {
  actionId: string;
  actionType: ButtonActionType;
  roleId: string | null;
  responseText: string | null;
  nextMessages: string[];
  createdAt: string;
}

interface ButtonProgressDocument {
  actionId: string;
  memberId: string;
  nextIndex: number;
}

interface SPointsLedgerDocument {
  memberId: string;
  points: number;
  rewardType: string;
  exchangeId: string;
  administratorId: string;
  reason: string;
  awardedAt: string;
}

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

function mapProfile(document: ProfileDocument): MemberProfile {
  return {
    userId: document.userId,
    about: document.about,
    writingInterests: document.writingInterests,
    preferredGenres: document.preferredGenres,
    favouriteWorks: document.favouriteWorks,
    contestsWon: document.contestsWon,
    aboutManuallyEdited: document.aboutManuallyEdited,
    introductionMessageId: document.introductionMessageId,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === 11000;
}

export class ProfileDatabase {
  private readonly profiles: Collection<ProfileDocument>;
  private readonly pointsLedger: Collection<SPointsLedgerDocument>;
  private readonly polls: Collection<PollDocument>;
  private readonly pollVotes: Collection<PollVoteDocument>;
  private readonly buttonActions: Collection<ButtonActionDocument>;
  private readonly buttonProgress: Collection<ButtonProgressDocument>;

  public constructor(database: Db, private readonly client?: MongoClient) {
    this.profiles = database.collection<ProfileDocument>("member_profiles");
    this.pointsLedger = database.collection<SPointsLedgerDocument>("s_points_ledger");
    this.polls = database.collection<PollDocument>("embed_polls");
    this.pollVotes = database.collection<PollVoteDocument>("embed_poll_votes");
    this.buttonActions = database.collection<ButtonActionDocument>("button_actions");
    this.buttonProgress = database.collection<ButtonProgressDocument>(
      "button_action_progress",
    );
  }

  public static async connect(uri: string, databaseName: string): Promise<ProfileDatabase> {
    if (!uri.trim() || !databaseName.trim()) {
      throw new Error("MongoDB connection URI and database name are required.");
    }

    const client = new MongoClient(uri);
    try {
      console.log("Connecting to MongoDB...");
      await client.connect();
      console.log("MongoDB connected; creating indexes...");
      const database = new ProfileDatabase(client.db(databaseName), client);
      await database.createIndexes();
      console.log("MongoDB startup complete.");
      return database;
    } catch (error: unknown) {
      await client.close();
      throw error;
    }
  }

  private async createIndexes(): Promise<void> {
    await Promise.all([
      this.profiles.createIndex({ userId: 1 }, { unique: true }),
      this.pointsLedger.createIndex(
        { memberId: 1, exchangeId: 1, rewardType: 1 },
        { unique: true },
      ),
      this.polls.createIndex({ pollId: 1 }, { unique: true }),
      this.pollVotes.createIndex(
        { pollId: 1, memberId: 1 },
        { unique: true },
      ),
      this.buttonActions.createIndex({ actionId: 1 }, { unique: true }),
      this.buttonProgress.createIndex(
        { actionId: 1, memberId: 1 },
        { unique: true },
      ),
    ]);
  }

  public async createProfile(userId: string): Promise<MemberProfile> {
    const now = new Date().toISOString();
    const document: ProfileDocument = {
      userId,
      about: "",
      writingInterests: "",
      preferredGenres: "",
      favouriteWorks: "",
      contestsWon: 0,
      aboutManuallyEdited: false,
      introductionMessageId: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.profiles.insertOne(document);
    return mapProfile(document);
  }

  public async getProfile(userId: string): Promise<MemberProfile | null> {
    const document = await this.profiles.findOne({ userId });
    return document ? mapProfile(document) : null;
  }

  public async getOrCreateProfile(userId: string): Promise<MemberProfile> {
    const now = new Date().toISOString();
    const document = await this.profiles.findOneAndUpdate(
      { userId },
      {
        $setOnInsert: {
          userId,
          about: "",
          writingInterests: "",
          preferredGenres: "",
          favouriteWorks: "",
          contestsWon: 0,
          aboutManuallyEdited: false,
          introductionMessageId: null,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: "after" },
    );
    if (!document) {
      throw new Error("Could not retrieve the member profile.");
    }
    return mapProfile(document);
  }

  public async updateAbout(userId: string, about: string): Promise<MemberProfile> {
    const validatedAbout = validateAbout(about);
    return this.updateProfile(userId, {
      about: validatedAbout,
      aboutManuallyEdited: true,
    });
  }

  public async updateWritingInterests(
    userId: string,
    interests: string,
  ): Promise<MemberProfile> {
    return this.updateProfile(userId, {
      writingInterests: validateProfileField(interests, "Writing interests"),
    });
  }

  public async updatePreferredGenres(
    userId: string,
    genres: string,
  ): Promise<MemberProfile> {
    return this.updateProfile(userId, {
      preferredGenres: validateProfileField(genres, "Preferred genres"),
    });
  }

  public async addContestsWon(
    userId: string,
    amount: number,
  ): Promise<MemberProfile> {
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
    const document = await this.profiles.findOneAndUpdate(
      { userId, contestsWon: { $lte: MAX_CONTESTS_WON - amount } },
      { $inc: { contestsWon: amount }, $set: { updatedAt: now } },
      { returnDocument: "after" },
    );

    if (!document) {
      if (!(await this.profiles.findOne({ userId }, { projection: { _id: 1 } }))) {
        throw new Error("Cannot update a profile that does not exist.");
      }
      throw new ProfileFieldValidationError(
        `Contest wins cannot exceed ${MAX_CONTESTS_WON}.`,
      );
    }
    return mapProfile(document);
  }

  public async createEmbedPoll(
    pollId: string,
    yesLabel: string,
    noLabel: string,
  ): Promise<void> {
    if (!pollId.trim() || !yesLabel.trim() || !noLabel.trim()) {
      throw new Error("A poll ID and both poll labels are required.");
    }

    await this.polls.insertOne({
      pollId,
      yesLabel,
      noLabel,
      createdAt: new Date().toISOString(),
    });
  }

  public async deleteEmbedPoll(pollId: string): Promise<void> {
    await Promise.all([
      this.pollVotes.deleteMany({ pollId }),
      this.polls.deleteOne({ pollId }),
    ]);
  }

  public async recordEmbedPollVote(
    pollId: string,
    memberId: string,
    choice: EmbedPollChoice,
  ): Promise<EmbedPollResult> {
    if (!pollId.trim() || !memberId.trim() || (choice !== "yes" && choice !== "no")) {
      throw new Error("A valid poll, member, and vote are required.");
    }

    const poll = await this.polls.findOne({ pollId });
    if (!poll) {
      throw new Error("This poll is no longer available.");
    }

    let previous: WithId<PollVoteDocument> | null;
    try {
      previous = await this.pollVotes.findOneAndUpdate(
        { pollId, memberId },
        { $set: { pollId, memberId, choice } },
        { upsert: true, returnDocument: "before" },
      );
    } catch (error: unknown) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
      previous = await this.pollVotes.findOneAndUpdate(
        { pollId, memberId },
        { $set: { choice } },
        { returnDocument: "before" },
      );
    }

    const [yes, no] = await Promise.all([
      this.pollVotes.countDocuments({ pollId, choice: "yes" }),
      this.pollVotes.countDocuments({ pollId, choice: "no" }),
    ]);

    return {
      yesLabel: poll.yesLabel,
      noLabel: poll.noLabel,
      yes,
      no,
      changed: previous?.choice !== choice,
      previousChoice: previous?.choice ?? null,
    };
  }

  public async createButtonActions(
    actions: readonly ButtonActionDefinition[],
  ): Promise<void> {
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

    const createdAt = new Date().toISOString();
    const insertedActionIds: string[] = [];
    try {
      for (const action of actions) {
        await this.buttonActions.insertOne({
          actionId: action.actionId,
          actionType: action.actionType,
          roleId: action.roleId ?? null,
          responseText: action.responseText ?? null,
          nextMessages: action.nextMessages ?? [],
          createdAt,
        });
        insertedActionIds.push(action.actionId);
      }
    } catch (error: unknown) {
      if (insertedActionIds.length > 0) {
        try {
          await this.buttonActions.deleteMany({
            actionId: { $in: insertedActionIds },
          });
        } catch (cleanupError: unknown) {
          throw new AggregateError(
            [error, cleanupError],
            "Could not create button actions or roll back the partial insert.",
          );
        }
      }
      throw error;
    }
  }

  public async getButtonAction(actionId: string): Promise<StoredButtonAction | null> {
    const document = await this.buttonActions.findOne({ actionId });
    if (!document) {
      return null;
    }
    return {
      actionId: document.actionId,
      actionType: document.actionType,
      roleId: document.roleId,
      responseText: document.responseText,
      nextMessages: document.nextMessages,
    };
  }

  public async advanceButtonSequence(
    actionId: string,
    memberId: string,
  ): Promise<string | null> {
    if (!actionId.trim() || !memberId.trim()) {
      throw new Error("A button action and member are required.");
    }

    const action = await this.getButtonAction(actionId);
    if (
      !action ||
      (action.actionType !== "next_public" && action.actionType !== "next_private")
    ) {
      throw new Error("This next-response button is no longer available.");
    }

    const filter = {
      actionId,
      memberId,
      nextIndex: { $lt: action.nextMessages.length },
    };
    const progress = await this.buttonProgress.findOneAndUpdate(
      filter,
      { $inc: { nextIndex: 1 } },
      { returnDocument: "before" },
    );
    if (progress) {
      return action.nextMessages[progress.nextIndex] ?? null;
    }

    try {
      await this.buttonProgress.insertOne({ actionId, memberId, nextIndex: 1 });
      return action.nextMessages[0] ?? null;
    } catch (error: unknown) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
    }

    const retry = await this.buttonProgress.findOneAndUpdate(
      filter,
      { $inc: { nextIndex: 1 } },
      { returnDocument: "before" },
    );
    return retry ? action.nextMessages[retry.nextIndex] ?? null : null;
  }

  public async deleteButtonActions(actionIds: readonly string[]): Promise<void> {
    if (actionIds.length === 0) {
      return;
    }

    await Promise.all([
      this.buttonProgress.deleteMany({ actionId: { $in: actionIds } }),
      this.buttonActions.deleteMany({ actionId: { $in: actionIds } }),
    ]);
  }

  public async updateFromIntroduction(
    userId: string,
    about: string | null,
    introductionMessageId: string,
    preserveAbout = false,
    writingInterests: string | null = null,
    preferredGenres: string | null = null,
    favouriteWorks: string | null = null,
  ): Promise<MemberProfile> {
    const validatedAbout = about === null ? "" : validateAbout(about);
    const existing = await this.profiles.findOne({ userId });
    if (!existing) {
      throw new Error("Cannot update a profile that does not exist.");
    }

    const now = new Date().toISOString();
    const changes: Partial<ProfileDocument> = {
      introductionMessageId,
      updatedAt: now,
    };
    if (!preserveAbout && !existing.aboutManuallyEdited) {
      changes.about = validatedAbout;
    }
    if (!existing.writingInterests && writingInterests !== null) {
      changes.writingInterests = writingInterests;
    }
    if (!existing.preferredGenres && preferredGenres !== null) {
      changes.preferredGenres = preferredGenres;
    }
    if (!existing.favouriteWorks && favouriteWorks !== null) {
      changes.favouriteWorks = favouriteWorks;
    }

    const updated = await this.profiles.findOneAndUpdate(
      { userId },
      { $set: changes },
      { returnDocument: "after" },
    );
    if (!updated) {
      throw new Error("Cannot update a profile that does not exist.");
    }
    return mapProfile(updated);
  }

  public async getSPoints(userId: string): Promise<number> {
    const [result] = await this.pointsLedger
      .aggregate<{ total: number }>([
        { $match: { memberId: userId } },
        { $group: { _id: null, total: { $sum: "$points" } } },
      ])
      .toArray();
    return result?.total ?? 0;
  }

  public async awardApprovedFeedbackExchange(
    exchangeId: string,
    providerId: string,
    recipientId: string,
  ): Promise<void> {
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
    await this.pointsLedger.bulkWrite([
      {
        updateOne: {
          filter: {
            memberId: providerId,
            exchangeId,
            rewardType: "APPROVED_FEEDBACK_PROVIDER",
          },
          update: {
            $setOnInsert: {
              memberId: providerId,
              points: 3,
              rewardType: "APPROVED_FEEDBACK_PROVIDER",
              exchangeId,
              administratorId: "",
              reason: "",
              awardedAt,
            },
          },
          upsert: true,
        },
      },
      {
        updateOne: {
          filter: {
            memberId: recipientId,
            exchangeId,
            rewardType: "APPROVED_FEEDBACK_RECIPIENT",
          },
          update: {
            $setOnInsert: {
              memberId: recipientId,
              points: 1,
              rewardType: "APPROVED_FEEDBACK_RECIPIENT",
              exchangeId,
              administratorId: "",
              reason: "",
              awardedAt,
            },
          },
          upsert: true,
        },
      },
    ]);
  }

  public async awardManualPoints(
    memberId: string,
    amount: number,
    administratorId: string,
    reason: string,
    transactionId: string,
  ): Promise<number> {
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

    try {
      await this.pointsLedger.insertOne({
        memberId,
        points: amount,
        rewardType: "MANUAL_AWARD",
        exchangeId: transactionId,
        administratorId,
        reason: trimmedReason,
        awardedAt: new Date().toISOString(),
      });
    } catch (error: unknown) {
      if (isDuplicateKeyError(error)) {
        throw new Error("This S Points award has already been processed.");
      }
      throw error;
    }

    return this.getSPoints(memberId);
  }

  public async close(): Promise<void> {
    await this.client?.close();
  }

  private async updateProfile(
    userId: string,
    changes: Partial<ProfileDocument>,
  ): Promise<MemberProfile> {
    const updated = await this.profiles.findOneAndUpdate(
      { userId },
      { $set: { ...changes, updatedAt: new Date().toISOString() } },
      { returnDocument: "after" },
    );
    if (!updated) {
      throw new Error("Cannot update a profile that does not exist.");
    }
    return mapProfile(updated);
  }
}
