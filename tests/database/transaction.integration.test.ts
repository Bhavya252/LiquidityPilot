
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import { pool } from "../../src/database/connection.js";
import { withTransaction } from "../../src/database/transaction.js";

import { SimulationRepository } from "../../src/database/repositories/simulation.repository.js";
import { OrderRepository } from "../../src/database/repositories/order.repository.js";

import type { VirtualOrder } from "../../src/execution/order-types.js";
import type { PortfolioConfig } from "../../src/portfolio/types.js";

const testPortfolioConfig: PortfolioConfig = {
    initialCashBalance: 10000,
    initialAssetBalance: 0.05,
    initialAverageEntryPrice: 90000,
    feeRate: 0.001
};

describe("PostgreSQL transaction integration", () => {
    const simulationRepository = new SimulationRepository();
    const orderRepository = new OrderRepository();

    let simulationId: string | undefined;

    afterEach(async () => {
        if (!simulationId) return;

        await pool.query(
            "DELETE FROM orders WHERE simulation_id = $1",
            [simulationId]
        );

        await pool.query(
            "DELETE FROM simulations WHERE id = $1",
            [simulationId]
        );

        simulationId = undefined;
    });

    afterAll(async () => {
        await pool.end();
    });

    it("should rollback an order update when a later operation fails", async () => {
        const simulation = await simulationRepository.createSimulation(testPortfolioConfig);
        simulationId = simulation.id;

        const now = Date.now();

        const order: VirtualOrder = {
            id: randomUUID(),
            side: "BUY",
            price: 90000,
            quantity: 0.05,
            filledQuantity: 0,
            remainingQuantity: 0.05,
            status: "OPEN",
            createdAt: now,
            updatedAt: now
        };

        // First, save the original order.
        await withTransaction(async (client) => {
            await orderRepository.createOrder(
                order,
                simulation.id,
                client
            );
        });

        const updatedOrder: VirtualOrder = {
            ...order,
            filledQuantity: 0.02,
            remainingQuantity: 0.03,
            status: "PARTIALLY_FILLED",
            updatedAt: now + 1000
        };

        // Update the order, then deliberately fail.
        await expect(
            withTransaction(async (client) => {
                await orderRepository.updateOrder(
                    updatedOrder,
                    simulation.id,
                    client
                );

                throw new Error("Simulated database operation failure.");
            })
        ).rejects.toThrow("Simulated database operation failure.");

        // Read using a fresh transaction to verify rollback.
        const persistedOrder = await withTransaction(async (client) => {
            return orderRepository.findById(order.id, client);
        });

        expect(persistedOrder).not.toBeNull();
        expect(Number(persistedOrder?.filled_quantity)).toBe(0);
        expect(persistedOrder?.status).toBe("OPEN");
    });
});
