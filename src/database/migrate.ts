import "dotenv/config";
import { runner } from "node-pg-migrate";

async function runMigrations(): Promise<void> {
    const port = Number(process.env.DB_PORT);

    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
        throw new Error("DB_PORT must be a valid port number.");
    }

    await runner({
        databaseUrl: {
            host: process.env.DB_HOST,
            port,
            database: process.env.DB_NAME,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD
        },
        dir: "migrations",
        direction: "up",
        migrationsTable: "pgmigrations",
        verbose: true
    });
}

runMigrations().catch((error: unknown) => {
    console.error("Migration failed:", error);
    process.exitCode = 1;
});