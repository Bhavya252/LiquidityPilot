
import { pool } from "../connection.js";

export interface Simulation {
    id: string;
    status: string;
    started_at: Date;
    ended_at: Date | null;
}

export class SimulationRepository {

    async createSimulation(): Promise<Simulation> {
        const query = `
            INSERT INTO simulations (status)
            VALUES ($1)
            RETURNING *;
        `;

        const result = await pool.query<Simulation>(
            query,
            ["RUNNING"]
        );

        const simulation = result.rows[0];

        if (!simulation) {
        throw new Error("Failed to create simulation.");
        }

        return simulation;
    }

    async findById(id: string): Promise<Simulation | null> {
        const query = `
            SELECT *
            FROM simulations
            WHERE id = $1;
        `;

        const result = await pool.query<Simulation>(
            query,
            [id]
        );

        return result.rows[0] ?? null;
    }

    async completeSimulation(id: string): Promise<Simulation | null> {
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
}
