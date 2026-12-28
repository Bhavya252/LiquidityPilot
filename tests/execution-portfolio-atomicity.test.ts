
import { describe, it, expect } from "vitest";

import { VirtualOrderManager } from "../src/execution/virtual-order-manager.js";
import { VirtualMatchingEngine } from "../src/execution/virtual-matching-engine.js";
import { VirtualExecutionEngine } from "../src/execution/virtual-execution-engine.js";
import { PortfolioManager } from "../src/portfolio/portfolio-manager.js";

describe("Execution and Portfolio Failure Handling", () => {
    it("should roll back all fills when a later fill in the batch fails", async () => {
        const orderManager = new VirtualOrderManager();
        const matchingEngine = new VirtualMatchingEngine();

        const executionEngine = new VirtualExecutionEngine(
            orderManager,
            matchingEngine
        );

        const portfolio = new PortfolioManager({
            initialCashBalance: 60,
            initialAssetBalance: 0.05,
            initialAverageEntryPrice: 47_000,
            feeRate: 0.001
        });

        // Each order individually costs less than $60,
        // but together they cost more than the available cash.
        const firstOrder = orderManager.createOrder({
            side: "BUY",
            price: 47_000,
            quantity: 0.001
        });

        const secondOrder = orderManager.createOrder({
            side: "BUY",
            price: 46_900,
            quantity: 0.001
        });

        const trade = {
            price: 46_800,
            quantity: 0.002,
            aggressorSide: "SELL" as const,
            timestamp: 1_700_000_000_000
        };

        const initialPortfolio = portfolio.getState();

        await expect(
            executionEngine.processTrade(trade, async fills => {
                portfolio.processFills(fills);
            })
        ).rejects.toThrow(
            "Insufficient cash balance to execute BUY fill."
        );

        // Neither order should have been updated.
        expect(orderManager.getOrder(firstOrder.id)?.status).toBe("OPEN");
        expect(orderManager.getOrder(secondOrder.id)?.status).toBe("OPEN");

        expect(orderManager.getOrder(firstOrder.id)?.filledQuantity).toBe(0);
        expect(orderManager.getOrder(secondOrder.id)?.filledQuantity).toBe(0);

        // No fills should have been committed.
        expect(executionEngine.getAllFills()).toHaveLength(0);

        // Portfolio should be exactly as it was before the trade.
        expect(portfolio.getState()).toEqual(initialPortfolio);
    });

    it("should not commit an execution when portfolio processing fails", async () => {
        const orderManager = new VirtualOrderManager();
        const matchingEngine = new VirtualMatchingEngine();

        const executionEngine = new VirtualExecutionEngine(
            orderManager,
            matchingEngine
        );

        // The portfolio has assets but no available cash.
        const portfolio = new PortfolioManager({
            initialCashBalance: 0,
            initialAssetBalance: 0.05,
            initialAverageEntryPrice: 47_000,
            feeRate: 0.001
        });

        const order = orderManager.createOrder({
            side: "BUY",
            price: 47_000,
            quantity: 0.001
        });

        const trade = {
            price: 46_990,
            quantity: 0.001,
            aggressorSide: "SELL" as const,
            timestamp: 1_700_000_000_000
        };

        // Portfolio processing should reject this BUY fill.
        await expect(
            executionEngine.processTrade(trade, async fills => {
                portfolio.processFills(fills);
            })
        ).rejects.toThrow(
            "Insufficient cash balance to execute BUY fill."
        );

        // The order must remain unchanged.
        const updatedOrder = orderManager.getOrder(order.id);

        expect(updatedOrder?.status).toBe("OPEN");
        expect(updatedOrder?.filledQuantity).toBe(0);
        expect(updatedOrder?.remainingQuantity).toBe(0.001);

        // No execution fill should have been recorded.
        expect(executionEngine.getAllFills()).toHaveLength(0);

        // Portfolio balances must also remain unchanged.
        expect(portfolio.getState().cashBalance).toBe(0);
        expect(portfolio.getState().assetBalance).toBe(0.05);
        expect(portfolio.getState().totalFees).toBe(0);
    });
});
