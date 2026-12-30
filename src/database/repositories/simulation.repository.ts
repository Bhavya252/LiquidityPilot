import { pool } from "../connection.js";
import type { PortfolioConfig } from "../../portfolio/types.js";
import type { PoolClient } from "pg";

export interface Simulation {
    id: string;
    status: string;
    started_at: Date;
    ended_at: Date | null;
    initial_cash_balance: string;
    initial_asset_balance: string;
    initial_average_entry_price: string;
    fee_rate: string;
}

export class SimulationRepository {
    async createSimulation(
        config: PortfolioConfig
    ): Promise<Simulation> {
        const query = `
            INSERT INTO simulations (
                status,
                initial_cash_balance,
                initial_asset_balance,
                initial_average_entry_price,
                fee_rate
            )
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *;
        `;

        const values = [
            "RUNNING",
            config.initialCashBalance,
            config.initialAssetBalance,
            config.initialAverageEntryPrice,
            config.feeRate
        ];

        const result = await pool.query<Simulation>(
            query,
            values
        );

        const simulation = result.rows[0];

        if (!simulation) {
            throw new Error("Failed to create simulation.");
        }

        return simulation;
    }

    async findById(
        id: string,
        client: PoolClient
    ): Promise<Simulation | null> {
        const query = `
            SELECT *
            FROM simulations
            WHERE id = $1;
        `;

        const result = await client.query<Simulation>(
            query,
            [id]
        );

        return result.rows[0] ?? null;
    }

    async findRunningSimulations(): Promise<Simulation[]> {
        const query = `
            SELECT *
            FROM simulations
            WHERE status = $1
            ORDER BY started_at DESC;
        `;

        const result = await pool.query<Simulation>(
            query,
            ["RUNNING"]
        );

        return result.rows;
    }

    async completeSimulation(
        id: string
    ): Promise<Simulation | null> {
        const query = `
            UPDATE simulations
            SET status = $1,
                ended_at = NOW()
            WHERE id = $2
            RETURNING *;
        `;

        const result = await pool.query<Simulation>(
            query,
            ["COMPLETED", id]
        );

        return result.rows[0] ?? null;
    }

    async failSimulation(
        id: string
    ): Promise<Simulation | null> {
        const query = `
            UPDATE simulations
            SET status = $1,
                ended_at = NOW()
            WHERE id = $2
              AND status = $3
            RETURNING *;
        `;

        const result = await pool.query<Simulation>(
            query,
            ["FAILED", id, "RUNNING"]
        );

        return result.rows[0] ?? null;
    }

    async stopSimulation(
        id: string
    ): Promise<Simulation | null> {
        const query = `
            UPDATE simulations
            SET status = $1,
                ended_at = NOW()
            WHERE id = $2
              AND status = $3
            RETURNING *;
        `;

        const result = await pool.query<Simulation>(
            query,
            ["STOPPED", id, "RUNNING"]
        );

        return result.rows[0] ?? null;
    }

    async resumeSimulation(
        id: string
    ): Promise<Simulation | null> {
        const query = `
            UPDATE simulations
            SET status = $1,
                ended_at = NULL
            WHERE id = $2
              AND status = $3
            RETURNING *;
        `;

        const result = await pool.query<Simulation>(
            query,
            ["RUNNING", id, "STOPPED"]
        );

        return result.rows[0] ?? null;
    }
}
