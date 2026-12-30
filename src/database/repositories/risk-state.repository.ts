
import type { PoolClient } from "pg";
import type { RiskState } from "../../risk/types.js";

export interface RiskStateRecord {
    simulation_id: string;
    trading_halted: boolean;
    halt_reason: string | null;
    daily_starting_equity: string;
    current_equity: string;
    daily_loss: string;
    updated_at: Date;
}

export class RiskStateRepository {
    async save(
        simulationId: string,
        state: RiskState,
        client: PoolClient
    ): Promise<RiskStateRecord> {
        const query = `
            INSERT INTO risk_state (
                simulation_id,
                trading_halted,
                halt_reason,
                daily_starting_equity,
                current_equity,
                daily_loss,
                updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, NOW())
            ON CONFLICT (simulation_id)
            DO UPDATE SET
                trading_halted = EXCLUDED.trading_halted,
                halt_reason = EXCLUDED.halt_reason,
                daily_starting_equity = EXCLUDED.daily_starting_equity,
                current_equity = EXCLUDED.current_equity,
                daily_loss = EXCLUDED.daily_loss,
                updated_at = NOW()
            RETURNING *;
        `;

        const values = [
            simulationId,
            state.tradingHalted,
            state.haltReason,
            state.dailyStartingEquity,
            state.currentEquity,
            state.dailyLoss
        ];

        const result = await client.query<RiskStateRecord>(
            query,
            values
        );

        const savedState = result.rows[0];

        if (!savedState) {
            throw new Error("Failed to save risk state.");
        }

        return savedState;
    }

    async findBySimulationId(
        simulationId: string,
        client: PoolClient
    ): Promise<RiskStateRecord | null> {
        const query = `
            SELECT *
            FROM risk_state
            WHERE simulation_id = $1;
        `;

        const result = await client.query<RiskStateRecord>(
            query,
            [simulationId]
        );

        return result.rows[0] ?? null;
    }
}
