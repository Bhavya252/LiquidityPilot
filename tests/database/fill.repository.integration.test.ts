
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import { pool } from "../../src/database/connection.js";
import { withTransaction } from "../../src/database/transaction.js";

import { SimulationRepository } from "../../src/database/repositories/simulation.repository.js";
import { OrderRepository } from "../../src/database/repositories/order.repository.js";
import { FillRepository } from "../../src/database/repositories/fill.repository.js";

import type { VirtualOrder, VirtualFill } from "../../src/execution/order-types.js";
import type { PortfolioConfig } from "../../src/portfolio/types.js";

const testPortfolioConfig: PortfolioConfig = {
    initialCashBalance: 10000,
    initialAssetBalance: 0.05,
    initialAverageEntryPrice: 90000,
    feeRate: 0.001
};

describe("FillRepository - PostgreSQL integration", () => {
    const simulationRepository = new SimulationRepository();
    const orderRepository = new OrderRepository();
    const fillRepository = new FillRepository();

    let simulationId: string | undefined;

    afterEach(async () => {
        if (!simulationId) return;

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

    it("should persist a fill linked to an existing order", async () => {
        // Arrange: create a simulation.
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

        const fill: VirtualFill = {
            id: randomUUID(),
            orderId: order.id,
            side: "BUY",
            price: 89990,
            quantity: 0.02,
            timestamp: now
        };

        // Act: persist the order and fill in one transaction.
        const savedFill = await withTransaction(async (client) => {
            await orderRepository.createOrder(
                order,
                simulation.id,
                client
            );

            return fillRepository.createFill(fill, client);
        });

        // Assert: verify the actual PostgreSQL record.
        expect(savedFill.id).toBe(fill.id);
        expect(savedFill.order_id).toBe(order.id);
        expect(savedFill.side).toBe("BUY");
        expect(Number(savedFill.price)).toBe(89990);
        expect(Number(savedFill.quantity)).toBe(0.02);
        expect(savedFill.executed_at.getTime()).toBe(now);
    });
});
