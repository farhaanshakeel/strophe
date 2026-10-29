import dotenv from "dotenv";

dotenv.config();

export interface Config {
  token: string;
  clientId: string;
  guildId: string;
}

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): Config {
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
