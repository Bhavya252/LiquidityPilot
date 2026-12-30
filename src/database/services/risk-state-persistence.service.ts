
import type { RiskState } from "../../risk/types.js";

import { withTransaction } from "../transaction.js";
import { RiskStateRepository } from "../repositories/risk-state.repository.js";

export class RiskStatePersistenceService {
    constructor(
        private readonly riskStateRepository = new RiskStateRepository()
    ) {}

    async persist(
        simulationId: string,
        state: RiskState
    ): Promise<void> {
        await withTransaction(async (client) => {
            await this.riskStateRepository.save(
                simulationId,
                state,
                client
            );
        });
    }

    async load(simulationId: string): Promise<RiskState | null> {
        return withTransaction(async (client) => {
            const record =
                await this.riskStateRepository.findBySimulationId(
                    simulationId,
                    client
                );

            if (!record) {
                return null;
            }

            return {
                tradingHalted: record.trading_halted,
                haltReason: record.halt_reason,
                dailyStartingEquity: Number(
                    record.daily_starting_equity
                ),
                currentEquity: Number(record.current_equity),
                dailyLoss: Number(record.daily_loss)
            };
        });
    }
}
