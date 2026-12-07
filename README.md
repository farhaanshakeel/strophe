# Strophe

## Database setup

The bot stores profiles, S Points, polls, and button actions in MongoDB. Create a MongoDB database and set these environment variables for the bot:

- `MONGODB_URI`: MongoDB connection string.
- `MONGODB_DATABASE`: database name.
- `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and `DISCORD_GUILD_ID`: Discord application settings.

Keep the MongoDB URI private. Add these values to the host's environment settings rather than committing them to the repository.

### Registering slash commands

Register the slash commands in the configured Discord guild whenever command definitions change:

```powershell
npm run register-commands
```

The `.env` file must contain `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and `DISCORD_GUILD_ID`.

### Moving existing SQLite data

Before deploying the MongoDB-backed version, migrate the existing SQLite database once from a machine that can access both databases:

```powershell
$env:MONGODB_URI = "your MongoDB connection string"
$env:MONGODB_DATABASE = "strophe"
npm run migrate:mongodb
```

By default, the migration reads `data/strophe.sqlite`. To select another SQLite file, set `SQLITE_PATH` before running the command. The importer can be run again safely; it upserts the old records without clearing other MongoDB data.

The bot itself requires Node.js 20.19 or newer; the SQLite migration command uses `node:sqlite` and requires Node.js 22.12 or newer. For Render, use a worker service for this Discord gateway bot and provide the environment variables above. No SQLite disk or HTTP ping endpoint is needed after the migration.
