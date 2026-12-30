
import { describe, it, expect, beforeEach } from "vitest";

import { VirtualOrderManager } from "../src/execution/virtual-order-manager.js";
import { VirtualMatchingEngine } from "../src/execution/virtual-matching-engine.js";
import { VirtualExecutionEngine } from "../src/execution/virtual-execution-engine.js";

import type { MarketTrade } from "../src/execution/order-types.js";

describe("VirtualExecutionEngine", () => {
    let orderManager: VirtualOrderManager;
    let matchingEngine: VirtualMatchingEngine;
    let executionEngine: VirtualExecutionEngine;

    beforeEach(() => {
        orderManager = new VirtualOrderManager();
        matchingEngine = new VirtualMatchingEngine();

        executionEngine = new VirtualExecutionEngine(
            orderManager,
            matchingEngine
        );
    });

    it("should update the manager's stored order after a fill", async () => {
        const order = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        await executionEngine.processTrade(trade);

        const updatedOrder = orderManager.getOrder(order.id);

        expect(updatedOrder?.status).toBe("FILLED");
        expect(updatedOrder?.filledQuantity).toBe(0.001);
        expect(updatedOrder?.remainingQuantity).toBe(0);
    });

    it("should record fills in execution history", async () => {
        orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        const newFills = await executionEngine.processTrade(trade);

        expect(newFills).toHaveLength(1);
        expect(executionEngine.getAllFills()).toHaveLength(1);
        expect(newFills[0].quantity).toBe(0.001);
    });

    it("should distribute trade quantity across multiple eligible orders", async () => {
        const firstOrder = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.0006
        });

        const secondOrder = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.0006
        });

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        const fills = await executionEngine.processTrade(trade);

        expect(fills).toHaveLength(2);

        const updatedFirst = orderManager.getOrder(firstOrder.id);
        const updatedSecond = orderManager.getOrder(secondOrder.id);

        expect(updatedFirst?.filledQuantity).toBe(0.0006);
        expect(updatedFirst?.status).toBe("FILLED");

        expect(updatedSecond?.filledQuantity).toBeCloseTo(0.0004, 8);
        expect(updatedSecond?.remainingQuantity).toBeCloseTo(0.0002, 8);
        expect(updatedSecond?.status).toBe("PARTIALLY_FILLED");

        const totalFilled = fills.reduce(
            (total, fill) => total + fill.quantity,
            0
        );

        expect(totalFilled).toBeCloseTo(0.001, 8);
    });

    it("should prioritize better-priced BUY orders", async () => {
        const lowerPricedOrder = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        const higherPricedOrder = orderManager.createOrder({
            side: "BUY",
            price: 99950,
            quantity: 0.001
        });

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        await executionEngine.processTrade(trade);

        expect(
            orderManager.getOrder(higherPricedOrder.id)?.status
        ).toBe("FILLED");

        expect(
            orderManager.getOrder(lowerPricedOrder.id)?.status
        ).toBe("OPEN");
    });

    it("should not match cancelled orders", async () => {
        const order = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        orderManager.cancelOrder(order.id);

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        const fills = await executionEngine.processTrade(trade);

        expect(fills).toHaveLength(0);
        expect(orderManager.getOrder(order.id)?.status).toBe("CANCELLED");
    });

    it("should reject invalid market trades", async () => {
        const invalidTrade = {
            price: 0,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        } as MarketTrade;

        await expect(
            executionEngine.processTrade(invalidTrade)
        ).rejects.toThrow("Invalid market trade.");
    });

    it("should return copies of fill history", async () => {
        orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        await executionEngine.processTrade({
            price: 99890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        });

        const fills = executionEngine.getAllFills();
        fills.pop();

        expect(executionEngine.getAllFills()).toHaveLength(1);
    });
    it("should not commit order changes or fills when beforeCommit fails", async () => {
    const order = orderManager.createOrder({
        side: "BUY",
        price: 99900,
        quantity: 0.001
    });

    const trade: MarketTrade = {
        price: 99890,
        quantity: 0.001,
        aggressorSide: "SELL",
        timestamp: Date.now()
    };

    await expect(
        executionEngine.processTrade(
            trade,
            async () => {
                throw new Error("Database persistence failed.");
            }
        )
    ).rejects.toThrow("Database persistence failed.");

    const storedOrder = orderManager.getOrder(order.id);

    expect(storedOrder?.status).toBe("OPEN");
    expect(storedOrder?.filledQuantity).toBe(0);
    expect(storedOrder?.remainingQuantity).toBe(0.001);

    expect(executionEngine.getAllFills()).toHaveLength(0);
});

it("should commit order changes after beforeCommit succeeds", async () => {
    const order = orderManager.createOrder({
        side: "BUY",
        price: 99900,
        quantity: 0.001
    });

    const trade: MarketTrade = {
        price: 99890,
        quantity: 0.001,
        aggressorSide: "SELL",
        timestamp: Date.now()
    };

    let callbackCalled = false;

    const fills = await executionEngine.processTrade(
        trade,
        async (newFills, updatedOrders) => {
            callbackCalled = true;

            expect(newFills).toHaveLength(1);
            expect(updatedOrders).toHaveLength(1);
        }
    );

    expect(callbackCalled).toBe(true);
    expect(fills).toHaveLength(1);
    expect(orderManager.getOrder(order.id)?.status).toBe("FILLED");
    expect(executionEngine.getAllFills()).toHaveLength(1);
});
});
