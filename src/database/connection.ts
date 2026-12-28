
import "dotenv/config";
import { Pool } from "pg";

function getRequiredEnv(name: string): string {
    const value = process.env[name];

    if (!value) {
        throw new Error(`Missing required environment variable: ${name}`);
    }

    return value;
}

const port = Number(process.env.DB_PORT);

if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("DB_PORT must be a valid port number.");
}

export const pool = new Pool({
    host: getRequiredEnv("DB_HOST"),
    port,
    database: getRequiredEnv("DB_NAME"),
    user: getRequiredEnv("DB_USER"),
    password: getRequiredEnv("DB_PASSWORD"),

    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000
});

pool.on("error", (error) => {
    console.error("Unexpected PostgreSQL pool error:", error);
});
