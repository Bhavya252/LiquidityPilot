
import {
    afterAll,
    afterEach,
    describe,
    expect,
    it
} from "vitest";

import { pool } from "../../src/database/connection.js";
import { SimulationRepository } from "../../src/database/repositories/simulation.repository.js";

import type { PortfolioConfig } from "../../src/portfolio/types.js";

const testPortfolioConfig: PortfolioConfig = {
    initialCashBalance: 10_000,
    initialAssetBalance: 0.05,
    initialAverageEntryPrice: 90_000,
    feeRate: 0.001
};

describe("Simulation lifecycle - PostgreSQL integration", () => {
    const simulationRepository = new SimulationRepository();

    const createdSimulationIds: string[] = [];

    afterEach(async () => {
        for (const simulationId of createdSimulationIds) {
            await pool.query(
                "DELETE FROM simulations WHERE id = $1",
                [simulationId]
            );
        }

        createdSimulationIds.length = 0;
    });

    afterAll(async () => {
        await pool.end();
    });

    async function createTestSimulation(): Promise<string> {
        const simulation =
            await simulationRepository.createSimulation(
                testPortfolioConfig
            );

        createdSimulationIds.push(simulation.id);

        return simulation.id;
    }

    it("should return existing RUNNING simulations when no new simulation is created", async () => {
        const simulationId = await createTestSimulation();

        const runningSimulations =
            await simulationRepository.findRunningSimulations();

        const runningIds = runningSimulations.map(
            simulation => simulation.id
        );

        expect(runningIds).toContain(simulationId);
    });

    it("should find an existing RUNNING simulation", async () => {
        const simulationId = await createTestSimulation();

        const runningSimulations =
            await simulationRepository.findRunningSimulations();

        const foundSimulation = runningSimulations.find(
            simulation => simulation.id === simulationId
        );

        expect(foundSimulation).toBeDefined();
        expect(foundSimulation?.status).toBe("RUNNING");
    });

    it("should find multiple RUNNING simulations", async () => {
        const firstId = await createTestSimulation();
        const secondId = await createTestSimulation();

        const runningSimulations =
            await simulationRepository.findRunningSimulations();

        const runningIds = runningSimulations.map(
            simulation => simulation.id
        );

        expect(runningIds).toContain(firstId);
        expect(runningIds).toContain(secondId);
    });

    it("should not return a completed simulation", async () => {
        const simulationId = await createTestSimulation();

        await simulationRepository.completeSimulation(simulationId);

        const runningSimulations =
            await simulationRepository.findRunningSimulations();

        expect(
            runningSimulations.some(
                simulation => simulation.id === simulationId
            )
        ).toBe(false);
    });

    it("should change a RUNNING simulation to FAILED", async () => {
        const simulationId = await createTestSimulation();

        const failedSimulation =
            await simulationRepository.failSimulation(simulationId);

        expect(failedSimulation).not.toBeNull();
        expect(failedSimulation?.id).toBe(simulationId);
        expect(failedSimulation?.status).toBe("FAILED");
        expect(failedSimulation?.ended_at).not.toBeNull();
    });

    it("should return null when trying to fail an already FAILED simulation", async () => {
        const simulationId = await createTestSimulation();

        const firstAttempt =
            await simulationRepository.failSimulation(simulationId);

        const secondAttempt =
            await simulationRepository.failSimulation(simulationId);

        expect(firstAttempt?.status).toBe("FAILED");
        expect(secondAttempt).toBeNull();
    });
});
