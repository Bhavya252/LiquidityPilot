
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import { pool } from "../../src/database/connection.js";
import { withTransaction } from "../../src/database/transaction.js";

import { SimulationRepository } from "../../src/database/repositories/simulation.repository.js";
import { OrderRepository } from "../../src/database/repositories/order.repository.js";
import { ExecutionPersistenceService } from "../../src/database/services/execution-persistence.service.js";

import type { VirtualOrder, VirtualFill } from "../../src/execution/order-types.js";

import type { PortfolioConfig } from "../../src/portfolio/types.js";
import { PortfolioManager } from "../../src/portfolio/portfolio-manager.js";

const testPortfolioConfig: PortfolioConfig = {
    initialCashBalance: 10000,
    initialAssetBalance: 0.05,
    initialAverageEntryPrice: 90000,
    feeRate: 0.001
};

describe("ExecutionPersistenceService - PostgreSQL integration", () => {
    const simulationRepository = new SimulationRepository();
    const orderRepository = new OrderRepository();
    const persistenceService = new ExecutionPersistenceService();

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

    async function createTestOrder(): Promise<VirtualOrder> {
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

        await withTransaction(async (client) => {
            await orderRepository.createOrder(
                order,
                simulation.id,
                client
            );
        });

        return order;
    }

    it("should persist an order update and its fill together", async () => {
        const order = await createTestOrder();

        const now = Date.now();

        const updatedOrder: VirtualOrder = {
            ...order,
            filledQuantity: 0.02,
            remainingQuantity: 0.03,
            status: "PARTIALLY_FILLED",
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

        await persistenceService.persistExecution(
            simulationId!,
            [fill],
            [updatedOrder]
        );

        const result = await withTransaction(async (client) => {
            const savedOrder = await orderRepository.findById(
                order.id,
                client
            );

            const savedFill = await client.query(
                "SELECT * FROM fills WHERE id = $1",
                [fill.id]
            );

            return {
                savedOrder,
                savedFill: savedFill.rows[0]
            };
        });

        expect(result.savedOrder?.status).toBe("PARTIALLY_FILLED");
        expect(Number(result.savedOrder?.filled_quantity)).toBe(0.02);

        expect(result.savedFill).toBeDefined();
        expect(result.savedFill.order_id).toBe(order.id);
        expect(Number(result.savedFill.quantity)).toBe(0.02);
    });


it("should reconcile portfolio balances with a persisted fill", async () => {
    const order = await createTestOrder();

    const now = Date.now();

    const updatedOrder: VirtualOrder = {
        ...order,
        filledQuantity: 0.01,
        remainingQuantity: 0.04,
        status: "PARTIALLY_FILLED",
        updatedAt: now
    };

    const fill: VirtualFill = {
        id: randomUUID(),
        orderId: order.id,
        side: "BUY",
        price: 89_990,
        quantity: 0.01,
        timestamp: now
    };

    // Persist the order update and fill.
    await persistenceService.persistExecution(
        simulationId!,
        [fill],
        [updatedOrder]
    );

    // Retrieve the persisted fill.
    const savedFill = await withTransaction(async (client) => {
        const result = await client.query(
            "SELECT * FROM fills WHERE id = $1",
            [fill.id]
        );

        return result.rows[0];
    });

    expect(savedFill).toBeDefined();

    // Reconstruct the VirtualFill from the database record.
    
    const persistedFill: VirtualFill = {
    id: savedFill.id,
    orderId: savedFill.order_id,
    side: savedFill.side,
    price: Number(savedFill.price),
    quantity: Number(savedFill.quantity),
    timestamp: savedFill.executed_at.getTime()
    };


    // Process the persisted fill through the portfolio manager.
    const portfolio = new PortfolioManager(testPortfolioConfig);

    const state = portfolio.processFill(persistedFill);

    expect(state.cashBalance).toBeCloseTo(9_099.2001);
    expect(state.assetBalance).toBeCloseTo(0.06);
    expect(state.totalFees).toBeCloseTo(0.8999);
});


    it("should rollback the order update if fill persistence fails", async () => {
        const order = await createTestOrder();

        const updatedOrder: VirtualOrder = {
            ...order,
            filledQuantity: 0.02,
            remainingQuantity: 0.03,
            status: "PARTIALLY_FILLED",
            updatedAt: Date.now()
        };

        // Use an invalid order ID to deliberately violate the foreign key.
        const invalidFill: VirtualFill = {
            id: randomUUID(),
            orderId: randomUUID(),
            side: "BUY",
            price: 89990,
            quantity: 0.02,
            timestamp: Date.now()
        };

        await expect(
            persistenceService.persistExecution(
                simulationId!,
                [invalidFill],
                [updatedOrder]
            )
        ).rejects.toThrow();

        const persistedOrder = await withTransaction(async (client) => {
            return orderRepository.findById(order.id, client);
        });

        expect(persistedOrder?.status).toBe("OPEN");
        expect(Number(persistedOrder?.filled_quantity)).toBe(0);
    });


    it("should persist a newly created order", async () => {
        const existingOrder = await createTestOrder();

        const newOrder: VirtualOrder = {
            ...existingOrder,
            id: randomUUID(),
            side: "SELL",
            price: 90100,
            quantity: 0.03,
            filledQuantity: 0,
            remainingQuantity: 0.03,
            status: "OPEN",
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };

        await persistenceService.persistOrderChanges(
            simulationId!,
            [],
            [newOrder]
        );

        const savedOrder = await withTransaction(async (client) => {
            return orderRepository.findById(newOrder.id, client);
        });

        expect(savedOrder).toBeDefined();
        expect(savedOrder?.side).toBe("SELL");
        expect(Number(savedOrder?.price)).toBe(90100);
        expect(savedOrder?.status).toBe("OPEN");
    });

    it("should persist an order cancellation", async () => {
        const order = await createTestOrder();

        await persistenceService.persistOrderChanges(
            simulationId!,
            [order],
            []
        );

        const savedOrder = await withTransaction(async (client) => {
            return orderRepository.findById(order.id, client);
        });

        expect(savedOrder?.status).toBe("CANCELLED");
    });

    it("should cancel an old order and persist its replacement", async () => {
        const oldOrder = await createTestOrder();

        const replacementOrder: VirtualOrder = {
            ...oldOrder,
            id: randomUUID(),
            price: 90100,
            quantity: 0.03,
            filledQuantity: 0,
            remainingQuantity: 0.03,
            status: "OPEN",
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };

        await persistenceService.persistOrderChanges(
            simulationId!,
            [oldOrder],
            [replacementOrder]
        );

        const result = await withTransaction(async (client) => {
            const savedOldOrder = await orderRepository.findById(
                oldOrder.id,
                client
            );

            const savedReplacement = await orderRepository.findById(
                replacementOrder.id,
                client
            );

            return { savedOldOrder, savedReplacement };
        });

        expect(result.savedOldOrder?.status).toBe("CANCELLED");
        expect(result.savedReplacement?.status).toBe("OPEN");
        expect(Number(result.savedReplacement?.price)).toBe(90100);
    });

    it("should rollback cancellation if replacement insertion fails", async () => {
        const oldOrder = await createTestOrder();

        // Reusing the existing order ID deliberately causes a primary-key
        // violation when the replacement is inserted.
        const invalidReplacement: VirtualOrder = {
            ...oldOrder,
            price: 90100,
            updatedAt: Date.now(),
        };

        await expect(
            persistenceService.persistOrderChanges(
                simulationId!,
                [oldOrder],
                [invalidReplacement]
            )
        ).rejects.toThrow();

        const savedOrder = await withTransaction(async (client) => {
            return orderRepository.findById(oldOrder.id, client);
        });

        // The cancellation must have been rolled back.
        expect(savedOrder?.status).toBe("OPEN");
    });

});
