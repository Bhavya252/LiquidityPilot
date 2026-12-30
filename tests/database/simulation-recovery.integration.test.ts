
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import { pool } from "../../src/database/connection.js";
import { withTransaction } from "../../src/database/transaction.js";

import { SimulationRepository } from "../../src/database/repositories/simulation.repository.js";
import { OrderRepository } from "../../src/database/repositories/order.repository.js";
import { FillRepository } from "../../src/database/repositories/fill.repository.js";

import { SimulationRecoveryService } from "../../src/database/services/simulation-recovery.service.js";
import { RiskStatePersistenceService } from "../../src/database/services/risk-state-persistence.service.js";

import { VirtualOrderManager } from "../../src/execution/virtual-order-manager.js";
import { VirtualMatchingEngine } from "../../src/execution/virtual-matching-engine.js";
import { VirtualExecutionEngine } from "../../src/execution/virtual-execution-engine.js";

import type { PortfolioConfig } from "../../src/portfolio/types.js";
import type { VirtualOrder, VirtualFill } from "../../src/execution/order-types.js";
import type { RiskState } from "../../src/risk/types.js";

describe("SimulationRecoveryService - PostgreSQL integration", () => {
    const simulationRepository = new SimulationRepository();
    const orderRepository = new OrderRepository();
    const fillRepository = new FillRepository();

    const recoveryService = new SimulationRecoveryService();
    const riskStatePersistenceService = new RiskStatePersistenceService();

    const testPortfolioConfig: PortfolioConfig = {
        initialCashBalance: 10_000,
        initialAssetBalance: 0.05,
        initialAverageEntryPrice: 90_000,
        feeRate: 0.001
    };

    const testRiskState: RiskState = {
        tradingHalted: false,
        haltReason: null,
        dailyStartingEquity: 14_500,
        currentEquity: 14_400,
        dailyLoss: 100
    };

    const createdSimulationIds: string[] = [];

    afterEach(async () => {
        for (const simulationId of createdSimulationIds) {
            await pool.query(
                `DELETE FROM fills
                 WHERE order_id IN (
                     SELECT id FROM orders WHERE simulation_id = $1
                 )`,
                [simulationId]
            );

            await pool.query(
                "DELETE FROM orders WHERE simulation_id = $1",
                [simulationId]
            );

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

    async function createTestSimulation() {
        const simulation =
            await simulationRepository.createSimulation(
                testPortfolioConfig
            );

        createdSimulationIds.push(simulation.id);

        return simulation;
    }

    async function createSimulationWithExecutionData() {
        const simulation = await createTestSimulation();

        const now = Date.now();

        const order: VirtualOrder = {
            id: randomUUID(),
            side: "BUY",
            price: 90_000,
            quantity: 0.05,
            filledQuantity: 0.02,
            remainingQuantity: 0.03,
            status: "PARTIALLY_FILLED",
            createdAt: now - 2_000,
            updatedAt: now
        };

        const fill: VirtualFill = {
            id: randomUUID(),
            orderId: order.id,
            side: "BUY",
            price: 89_990,
            quantity: 0.02,
            timestamp: now - 1_000
        };

        await withTransaction(async (client) => {
            await orderRepository.createOrder(
                order,
                simulation.id,
                client
            );

            await fillRepository.createFill(fill, client);
        });

        await riskStatePersistenceService.persist(
            simulation.id,
            testRiskState
        );

        return {
            simulation,
            order,
            fill
        };
    }

    it("should load simulation configuration, orders, fills and risk state", async () => {
        const { simulation, order, fill } =
            await createSimulationWithExecutionData();

        const recovery =
            await recoveryService.loadSimulation(simulation.id);

        expect(recovery.simulation.id).toBe(simulation.id);

        expect(recovery.portfolioConfig).toEqual(
            testPortfolioConfig
        );

        expect(recovery.orders).toHaveLength(1);
        expect(recovery.orders[0]).toMatchObject({
            id: order.id,
            side: "BUY",
            price: 90_000,
            quantity: 0.05,
            filledQuantity: 0.02,
            remainingQuantity: 0.03,
            status: "PARTIALLY_FILLED"
        });

        expect(recovery.fills).toHaveLength(1);
        expect(recovery.fills[0]).toMatchObject({
            id: fill.id,
            orderId: order.id,
            side: "BUY",
            price: 89_990,
            quantity: 0.02
        });

        expect(recovery.riskState).toEqual(testRiskState);
    });

    it("should restore orders, fills and portfolio balances", async () => {
        const { simulation, order, fill } =
            await createSimulationWithExecutionData();

        const recovery =
            await recoveryService.loadSimulation(simulation.id);

        // Start with empty in-memory execution components.
        const orderManager = new VirtualOrderManager();

        const executionEngine = new VirtualExecutionEngine(
            orderManager,
            new VirtualMatchingEngine()
        );

        // Restore the previously persisted state.
        const portfolioManager = recoveryService.restoreState(
            recovery,
            orderManager,
            executionEngine
        );

        // Verify restored order.
        expect(orderManager.getAllOrders()).toHaveLength(1);

        expect(orderManager.getOrder(order.id)).toMatchObject({
            id: order.id,
            status: "PARTIALLY_FILLED",
            filledQuantity: 0.02,
            remainingQuantity: 0.03
        });

        // Verify restored historical fills.
        expect(executionEngine.getAllFills()).toEqual([
            expect.objectContaining({
                id: fill.id,
                orderId: order.id,
                quantity: 0.02
            })
        ]);

        // Verify portfolio was reconstructed by replaying the fill.
        const portfolioState = portfolioManager.getState();

        expect(portfolioState.cashBalance).toBeCloseTo(
            8_198.4002,
            6
        );

        expect(portfolioState.assetBalance).toBeCloseTo(
            0.07,
            8
        );

        expect(portfolioState.totalFees).toBeCloseTo(
            1.7998,
            8
        );
    });

    it("should load an empty simulation without orders, fills or risk state", async () => {
        const simulation = await createTestSimulation();

        const recovery =
            await recoveryService.loadSimulation(simulation.id);

        expect(recovery.simulation.id).toBe(simulation.id);
        expect(recovery.orders).toEqual([]);
        expect(recovery.fills).toEqual([]);
        expect(recovery.riskState).toBeNull();

        const orderManager = new VirtualOrderManager();

        const executionEngine = new VirtualExecutionEngine(
            orderManager,
            new VirtualMatchingEngine()
        );

        const portfolioManager = recoveryService.restoreState(
            recovery,
            orderManager,
            executionEngine
        );

        expect(orderManager.getAllOrders()).toEqual([]);
        expect(executionEngine.getAllFills()).toEqual([]);

        expect(portfolioManager.getState().cashBalance).toBe(
            testPortfolioConfig.initialCashBalance
        );

        expect(portfolioManager.getState().assetBalance).toBe(
            testPortfolioConfig.initialAssetBalance
        );
    });

    it("should throw when the requested simulation does not exist", async () => {
        const missingSimulationId = randomUUID();

        await expect(
            recoveryService.loadSimulation(missingSimulationId)
        ).rejects.toThrow("Simulation not found.");
    });

    it("should reject recovery when persisted fill quantity does not match the order", async () => {
        const { simulation, order } =
            await createSimulationWithExecutionData();

        await pool.query(
            `UPDATE orders
             SET filled_quantity = $1
             WHERE id = $2`,
            [0.03, order.id]
        );

        await expect(
            recoveryService.loadSimulation(simulation.id)
        ).rejects.toThrow(
            "persisted fills total"
        );
    });
});

