
import { describe, it, expect, beforeEach } from "vitest";

import { MarketMakingStrategy } from "../src/strategy/market-making-strategy.js";

import { VirtualOrderManager } from "../src/execution/virtual-order-manager.js";
import { VirtualMatchingEngine } from "../src/execution/virtual-matching-engine.js";
import { VirtualExecutionEngine } from "../src/execution/virtual-execution-engine.js";
import { StrategyExecutionCoordinator } from "../src/execution/strategy-execution-coordinator.js";

import type { StrategyConfig, InventoryConfig } from "../src/strategy/types.js";

import type {
    MarketTrade,
    VirtualOrder
} from "../src/execution/order-types.js";

import type { ExecutionPersistenceService } from "../src/database/services/execution-persistence.service.js";

// Mock persistence: these unit tests should not access PostgreSQL.
const mockPersistenceService = {
    persistExecution: async () => {},
    persistOrderChanges: async () => {}
} as unknown as ExecutionPersistenceService;

// These tests run without risk controls.
// This helper makes their expectation explicit to TypeScript.
function requireOrder(order: VirtualOrder | null): VirtualOrder {
    if (order === null) {
        throw new Error("Expected an order, but no order was returned.");
    }

    return order;
}

describe("StrategyExecutionCoordinator", () => {
    let orderManager: VirtualOrderManager;
    let executionEngine: VirtualExecutionEngine;
    let coordinator: StrategyExecutionCoordinator;
    let strategyConfig: StrategyConfig;

    beforeEach(() => {
        strategyConfig = {
            targetSpreadBps: 20,
            quoteQuantity: 0.001,
            tickSize: 0.01
        };

        const inventoryConfig: InventoryConfig = {
            targetInventory: 0.05,
            maxInventoryDeviation: 0.10,
            maxInventorySkewBps: 10
        };

        const strategy = new MarketMakingStrategy(
            strategyConfig,
            inventoryConfig
        );

        orderManager = new VirtualOrderManager();

        const matchingEngine = new VirtualMatchingEngine();

        executionEngine = new VirtualExecutionEngine(
            orderManager,
            matchingEngine
        );

        coordinator = new StrategyExecutionCoordinator(
            strategy,
            orderManager,
            executionEngine,
            "test-simulation-id",
            mockPersistenceService,
            0.5
        );
    });

    it("should create BUY and SELL orders from strategy quotes", async () => {
        const result = await coordinator.updateQuotes(100000, 0.05);

        const buyOrder = requireOrder(result.buyOrder);
        const sellOrder = requireOrder(result.sellOrder);

        expect(buyOrder.side).toBe("BUY");
        expect(buyOrder.price).toBe(99900);
        expect(buyOrder.quantity).toBe(0.001);

        expect(sellOrder.side).toBe("SELL");
        expect(sellOrder.price).toBe(100100);
        expect(sellOrder.quantity).toBe(0.001);

        expect(coordinator.getAllOrders()).toHaveLength(2);
    });


it("should restore previous orders when order persistence fails", async () => {
    // First create valid BUY and SELL orders.
    const first = await coordinator.updateQuotes(100000, 0.05);

    const originalBuy = requireOrder(first.buyOrder);
    const originalSell = requireOrder(first.sellOrder);

    // Take a snapshot of the existing orders.
    const ordersBeforeUpdate = coordinator.getAllOrders();

    // Simulate a database persistence failure.
    const failingPersistenceService = {
        persistExecution: async () => {},
        persistOrderChanges: async () => {
            throw new Error("Database persistence failed.");
        }
    } as unknown as ExecutionPersistenceService;

    // Use the same order manager and execution engine.
    // Only the persistence service is different.
    const strategy = new MarketMakingStrategy(
        strategyConfig,
        {
            targetInventory: 0.05,
            maxInventoryDeviation: 0.10,
            maxInventorySkewBps: 10
        }
    );

    const failingCoordinator = new StrategyExecutionCoordinator(
        strategy,
        orderManager,
        executionEngine,
        "test-simulation-id",
        failingPersistenceService,
        0.5
    );

    // A changed market price triggers order replacement.
    await expect(
        failingCoordinator.updateQuotes(101000, 0.05)
    ).rejects.toThrow("Database persistence failed.");

    // Previous orders should be restored exactly.
    expect(orderManager.getOrder(originalBuy.id)).toEqual(originalBuy);
    expect(orderManager.getOrder(originalSell.id)).toEqual(originalSell);

    expect(coordinator.getAllOrders()).toEqual(ordersBeforeUpdate);
    });

    it("should not create duplicate orders when the quote is unchanged", async () => {
        const first = await coordinator.updateQuotes(100000, 0.05);
        const second = await coordinator.updateQuotes(100000, 0.05);

        const firstBuy = requireOrder(first.buyOrder);
        const firstSell = requireOrder(first.sellOrder);
        const secondBuy = requireOrder(second.buyOrder);
        const secondSell = requireOrder(second.sellOrder);

        expect(secondBuy.id).toBe(firstBuy.id);
        expect(secondSell.id).toBe(firstSell.id);

        expect(coordinator.getAllOrders()).toHaveLength(2);
    });

    it("should cancel and replace orders when the quote changes beyond the threshold", async () => {
        const first = await coordinator.updateQuotes(100000, 0.05);
        const second = await coordinator.updateQuotes(101000, 0.05);

        const firstBuy = requireOrder(first.buyOrder);
        const firstSell = requireOrder(first.sellOrder);
        const secondBuy = requireOrder(second.buyOrder);
        const secondSell = requireOrder(second.sellOrder);

        expect(secondBuy.id).not.toBe(firstBuy.id);
        expect(secondSell.id).not.toBe(firstSell.id);

        expect(
            orderManager.getOrder(firstBuy.id)?.status
        ).toBe("CANCELLED");

        expect(
            orderManager.getOrder(firstSell.id)?.status
        ).toBe("CANCELLED");

        expect(secondBuy.price).toBe(100899);
        expect(secondSell.price).toBe(101101);

        expect(coordinator.getAllOrders()).toHaveLength(4);
    });

    it("should retain existing orders when price changes are below the threshold", async () => {
        const first = await coordinator.updateQuotes(100000, 0.05);
        const second = await coordinator.updateQuotes(100000.25, 0.05);

        const firstBuy = requireOrder(first.buyOrder);
        const firstSell = requireOrder(first.sellOrder);
        const secondBuy = requireOrder(second.buyOrder);
        const secondSell = requireOrder(second.sellOrder);

        expect(secondBuy.id).toBe(firstBuy.id);
        expect(secondSell.id).toBe(firstSell.id);

        expect(coordinator.getAllOrders()).toHaveLength(2);

        expect(secondBuy.status).toBe("OPEN");
        expect(secondSell.status).toBe("OPEN");
    });

    it("should replace orders when the price change reaches the threshold", async () => {
        const first = await coordinator.updateQuotes(100000, 0.05);
        const second = await coordinator.updateQuotes(100000.51, 0.05);

        const firstBuy = requireOrder(first.buyOrder);
        const secondBuy = requireOrder(second.buyOrder);

        expect(secondBuy.id).not.toBe(firstBuy.id);

        expect(
            orderManager.getOrder(firstBuy.id)?.status
        ).toBe("CANCELLED");
    });

    it("should replace orders when the quantity changes even if price change is below threshold", async () => {
        const first = await coordinator.updateQuotes(100000, 0.05);

        strategyConfig.quoteQuantity = 0.002;

        const second = await coordinator.updateQuotes(100000.25, 0.05);

        const firstBuy = requireOrder(first.buyOrder);
        const firstSell = requireOrder(first.sellOrder);
        const secondBuy = requireOrder(second.buyOrder);
        const secondSell = requireOrder(second.sellOrder);

        expect(secondBuy.id).not.toBe(firstBuy.id);
        expect(secondSell.id).not.toBe(firstSell.id);

        expect(secondBuy.quantity).toBe(0.002);
        expect(secondSell.quantity).toBe(0.002);
    });

    it("should cancel duplicate active orders and create one replacement", async () => {
        const first = await coordinator.updateQuotes(100000, 0.05);
        const firstBuy = requireOrder(first.buyOrder);

        const duplicateBuy = orderManager.createOrder({
            side: "BUY",
            price: firstBuy.price,
            quantity: firstBuy.quantity
        });

        const second = await coordinator.updateQuotes(100000, 0.05);
        const secondBuy = requireOrder(second.buyOrder);

        expect(
            orderManager.getOrder(firstBuy.id)?.status
        ).toBe("CANCELLED");

        expect(
            orderManager.getOrder(duplicateBuy.id)?.status
        ).toBe("CANCELLED");

        expect(secondBuy.id).not.toBe(firstBuy.id);

        expect(
            coordinator.getAllOrders().filter(
                order =>
                    order.side === "BUY" &&
                    (
                        order.status === "OPEN" ||
                        order.status === "PARTIALLY_FILLED"
                    )
            )
        ).toHaveLength(1);
    });

    it("should reject a negative minimum price change", () => {
        const strategy = new MarketMakingStrategy(
            strategyConfig,
            {
                targetInventory: 0.05,
                maxInventoryDeviation: 0.10,
                maxInventorySkewBps: 10
            }
        );

        expect(() => {
            new StrategyExecutionCoordinator(
                strategy,
                orderManager,
                executionEngine,
                "test-simulation-id",
                mockPersistenceService,
                -0.5
            );
        }).toThrow(
            "Minimum price change must be a non-negative finite number."
        );
    });

    it("should process market trades and update order state", async () => {
        const result = await coordinator.updateQuotes(100000, 0.05);
        const buyOrder = requireOrder(result.buyOrder);

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        const fills = await coordinator.processTrade(trade);

        expect(fills).toHaveLength(1);
        expect(fills[0].orderId).toBe(buyOrder.id);

        expect(
            orderManager.getOrder(buyOrder.id)?.status
        ).toBe("FILLED");

        expect(coordinator.getAllFills()).toHaveLength(1);
    });

    it("should preserve a partially filled order when its quote is unchanged", async () => {
        const result = await coordinator.updateQuotes(100000, 0.05);
        const buyOrder = requireOrder(result.buyOrder);

        await coordinator.processTrade({
            price: 99890,
            quantity: 0.0004,
            aggressorSide: "SELL",
            timestamp: Date.now()
        });

        const updated = orderManager.getOrder(buyOrder.id);

        expect(updated?.status).toBe("PARTIALLY_FILLED");
        expect(updated?.remainingQuantity).toBeCloseTo(0.0006, 8);

        const refreshed = await coordinator.updateQuotes(100000, 0.05);
        const refreshedBuy = requireOrder(refreshed.buyOrder);

        expect(refreshedBuy.id).toBe(buyOrder.id);
        expect(refreshedBuy.status).toBe("PARTIALLY_FILLED");

        expect(coordinator.getAllOrders()).toHaveLength(2);
    });
});
