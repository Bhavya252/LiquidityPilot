
import { pool } from "./connection.js";
import type { PoolClient } from "pg";

const SIMULATION_LOCK_ID = 728194;

export class SimulationLock {
    private client: PoolClient | null = null;

    async acquire(): Promise<void> {
        if (this.client) {
            throw new Error("Simulation lock is already acquired.");
        }

        const client = await pool.connect();

        try {
            const result = await client.query<{ locked: boolean }>(
                "SELECT pg_try_advisory_lock($1) AS locked;",
                [SIMULATION_LOCK_ID]
            );

            if (!result.rows[0]?.locked) {
                throw new Error(
                    "Another LiquidityPilot process is already running."
                );
            }

            this.client = client;
        } catch (error) {
            client.release();
            throw error;
        }
    }

    async release(): Promise<void> {
        if (!this.client) {
            return;
        }

        const client = this.client;
        this.client = null;

        try {
            await client.query(
                "SELECT pg_advisory_unlock($1);",
                [SIMULATION_LOCK_ID]
            );
        } catch (error) {
            client.release(true);
            throw error;
        }

        client.release();
    }

    async runExclusively<T>(
        operation: () => Promise<T>
    ): Promise<T> {
        if (this.client) {
            throw new Error(
                "This SimulationLock instance already holds the lock."
            );
        }

        await this.acquire();

        try {
            return await operation();
        } finally {
            await this.release();
        }
    }
}
