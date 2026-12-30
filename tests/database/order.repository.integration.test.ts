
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

describe("OrderRepository - PostgreSQL integration", () => {
    const simulationRepository = new SimulationRepository();
    const orderRepository = new OrderRepository();

    let simulationId: string | undefined;

    afterEach(async () => {
        if (!simulationId) return;

        // Delete only records created for this test's simulation.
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

        simulationId = undefined;
    });

    afterAll(async () => {
        await pool.end();
    });

    it("should create an order and retrieve it from PostgreSQL", async () => {
        // Arrange: create a real parent simulation.
        const simulation = await simulationRepository.createSimulation(testPortfolioConfig  );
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

        // Act: insert and retrieve the order in a real transaction.
        const savedOrder = await withTransaction(async (client) => {
            await orderRepository.createOrder(
                order,
                simulation.id,
                client
            );

            return orderRepository.findById(order.id, client);
        });

        // Assert: verify the actual database record.
        expect(savedOrder).not.toBeNull();
        expect(savedOrder?.id).toBe(order.id);
        expect(savedOrder?.simulation_id).toBe(simulation.id);
        expect(savedOrder?.side).toBe("BUY");
        expect(Number(savedOrder?.price)).toBe(90000);
        expect(Number(savedOrder?.quantity)).toBe(0.05);
        expect(savedOrder?.status).toBe("OPEN");
    });
});
