
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { pool } from "../../src/database/connection.js";

import { SimulationRepository } from "../../src/database/repositories/simulation.repository.js";
import { RiskStatePersistenceService } from "../../src/database/services/risk-state-persistence.service.js";

import type { RiskState } from "../../src/risk/types.js";
import type { PortfolioConfig } from "../../src/portfolio/types.js";

const testPortfolioConfig: PortfolioConfig = {
    initialCashBalance: 10000,
    initialAssetBalance: 0.05,
    initialAverageEntryPrice: 90000,
    feeRate: 0.001
};

describe("RiskStatePersistenceService - PostgreSQL integration", () => {
    const simulationRepository = new SimulationRepository();
    const persistenceService = new RiskStatePersistenceService();

    let simulationId: string | undefined;

    afterEach(async () => {
        if (!simulationId) return;

        await pool.query(
            "DELETE FROM simulations WHERE id = $1",
            [simulationId]
        );

        simulationId = undefined;
    });

    afterAll(async () => {
        await pool.end();
    });

    async function createTestSimulation(): Promise<string> {
        const simulation = await simulationRepository.createSimulation(testPortfolioConfig);
        simulationId = simulation.id;

        return simulation.id;
    }

    it("should persist and load a risk state", async () => {
        const id = await createTestSimulation();

        const state: RiskState = {
            tradingHalted: false,
            haltReason: null,
            dailyStartingEquity: 10000,
            currentEquity: 9850,
            dailyLoss: 150
        };

        await persistenceService.persist(id, state);

        const loadedState = await persistenceService.load(id);

        expect(loadedState).toEqual(state);
    });

    it("should update an existing risk state instead of creating a duplicate", async () => {
        const id = await createTestSimulation();

        const initialState: RiskState = {
            tradingHalted: false,
            haltReason: null,
            dailyStartingEquity: 10000,
            currentEquity: 9850,
            dailyLoss: 150
        };

        const updatedState: RiskState = {
            tradingHalted: true,
            haltReason: "Maximum daily loss reached",
            dailyStartingEquity: 10000,
            currentEquity: 9400,
            dailyLoss: 600
        };

        await persistenceService.persist(id, initialState);
        await persistenceService.persist(id, updatedState);

        const loadedState = await persistenceService.load(id);

        expect(loadedState).toEqual(updatedState);

        const result = await pool.query(
            "SELECT COUNT(*) FROM risk_state WHERE simulation_id = $1",
            [id]
        );

        expect(Number(result.rows[0].count)).toBe(1);
    });

    it("should keep risk states isolated between simulations", async () => {
        const firstId = await createTestSimulation();

        const secondSimulation =
            await simulationRepository.createSimulation(testPortfolioConfig);

        const firstState: RiskState = {
            tradingHalted: false,
            haltReason: null,
            dailyStartingEquity: 10000,
            currentEquity: 9900,
            dailyLoss: 100
        };

        await persistenceService.persist(firstId, firstState);

        const secondState = await persistenceService.load(
            secondSimulation.id
        );

        expect(secondState).toBeNull();

        await pool.query(
            "DELETE FROM simulations WHERE id = $1",
            [secondSimulation.id]
        );
    });

    it("should return null when no risk state exists", async () => {
        const id = await createTestSimulation();

        const loadedState = await persistenceService.load(id);

        expect(loadedState).toBeNull();
    });
});
