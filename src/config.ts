import dotenv from "dotenv";

dotenv.config();

export interface DiscordConfig {
  token: string;
  clientId: string;
  guildId: string;
}

export interface Config extends DiscordConfig {
  mongodbUri: string;
  mongodbDatabase: string;
}

function getDiscordConfig(environment: NodeJS.ProcessEnv): DiscordConfig {
  const missing = ["DISCORD_TOKEN", "DISCORD_CLIENT_ID", "DISCORD_GUILD_ID"]
    .filter((name) => !environment[name]?.trim());

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }

  return {
    token: environment.DISCORD_TOKEN!.trim(),
    clientId: environment.DISCORD_CLIENT_ID!.trim(),
    guildId: environment.DISCORD_GUILD_ID!.trim(),
  };
}

export function loadDiscordConfig(
  environment: NodeJS.ProcessEnv = process.env,
): DiscordConfig {
  return getDiscordConfig(environment);
}

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): Config {
  const discordConfig = getDiscordConfig(environment);
  const missing = ["MONGODB_URI", "MONGODB_DATABASE"]
    .filter((name) => !environment[name]?.trim());

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }

  return {
    ...discordConfig,
    mongodbUri: environment.MONGODB_URI!.trim(),
    mongodbDatabase: environment.MONGODB_DATABASE!.trim(),
  };
}
