
import { describe, it, expect, beforeEach } from "vitest";

import { MarketMakingStrategy } from "../src/strategy/market-making-strategy.js";

import { VirtualOrderManager } from "../src/execution/virtual-order-manager.js";
import { VirtualMatchingEngine } from "../src/execution/virtual-matching-engine.js";
import { VirtualExecutionEngine } from "../src/execution/virtual-execution-engine.js";
import { StrategyExecutionCoordinator } from "../src/execution/strategy-execution-coordinator.js";

import type {
    StrategyConfig,
    InventoryConfig
} from "../src/strategy/types.js";

import type { MarketTrade } from "../src/execution/order-types.js";

describe("StrategyExecutionCoordinator", () => {
    let orderManager: VirtualOrderManager;
    let executionEngine: VirtualExecutionEngine;
    let coordinator: StrategyExecutionCoordinator;

    beforeEach(() => {
        const strategyConfig: StrategyConfig = {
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
            executionEngine
        );
    });

    it("should create BUY and SELL orders from strategy quotes", () => {
        const result = coordinator.updateQuotes(100000, 0.05);

        expect(result.buyOrder.side).toBe("BUY");
        expect(result.buyOrder.price).toBe(99900);
        expect(result.buyOrder.quantity).toBe(0.001);

        expect(result.sellOrder.side).toBe("SELL");
        expect(result.sellOrder.price).toBe(100100);
        expect(result.sellOrder.quantity).toBe(0.001);

        expect(coordinator.getAllOrders()).toHaveLength(2);
    });

    it("should not create duplicate orders when the quote is unchanged", () => {
        const first = coordinator.updateQuotes(100000, 0.05);

        const second = coordinator.updateQuotes(100000, 0.05);

        expect(second.buyOrder.id).toBe(first.buyOrder.id);
        expect(second.sellOrder.id).toBe(first.sellOrder.id);
        expect(coordinator.getAllOrders()).toHaveLength(2);
    });

    it("should cancel and replace orders when the quote changes", () => {
        const first = coordinator.updateQuotes(100000, 0.05);

        const second = coordinator.updateQuotes(101000, 0.05);

        expect(second.buyOrder.id).not.toBe(first.buyOrder.id);
        expect(second.sellOrder.id).not.toBe(first.sellOrder.id);

        expect(
            orderManager.getOrder(first.buyOrder.id)?.status
        ).toBe("CANCELLED");

        expect(
            orderManager.getOrder(first.sellOrder.id)?.status
        ).toBe("CANCELLED");

        expect(second.buyOrder.price).toBe(100899);
        expect(second.sellOrder.price).toBe(101101);

        expect(coordinator.getAllOrders()).toHaveLength(4);
    });

    it("should process market trades and update order state", () => {
        const { buyOrder } = coordinator.updateQuotes(100000, 0.05);

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        const fills = coordinator.processTrade(trade);

        expect(fills).toHaveLength(1);
        expect(fills[0].orderId).toBe(buyOrder.id);

        expect(
            orderManager.getOrder(buyOrder.id)?.status
        ).toBe("FILLED");

        expect(coordinator.getAllFills()).toHaveLength(1);
    });

    it("should preserve a partially filled order when its quote is unchanged", () => {
        const { buyOrder } = coordinator.updateQuotes(100000, 0.05);

        coordinator.processTrade({
            price: 99890,
            quantity: 0.0004,
            aggressorSide: "SELL",
            timestamp: Date.now()
        });

        const updated = orderManager.getOrder(buyOrder.id);

        expect(updated?.status).toBe("PARTIALLY_FILLED");
        expect(updated?.remainingQuantity).toBeCloseTo(0.0006, 8);

        const refreshed = coordinator.updateQuotes(100000, 0.05);

        expect(refreshed.buyOrder.id).toBe(buyOrder.id);
        expect(refreshed.buyOrder.status).toBe("PARTIALLY_FILLED");
        expect(coordinator.getAllOrders()).toHaveLength(2);
    });
});
