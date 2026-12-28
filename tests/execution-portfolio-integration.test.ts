
import { describe, expect, it } from "vitest";

import { VirtualOrderManager } from "../src/execution/virtual-order-manager.js";
import { VirtualMatchingEngine } from "../src/execution/virtual-matching-engine.js";
import { VirtualExecutionEngine } from "../src/execution/virtual-execution-engine.js";
import { PortfolioManager } from "../src/portfolio/portfolio-manager.js";

describe("Execution and Portfolio Integration", () => {
    it("should update portfolio balances after a BUY fill", async () => {
        const orderManager = new VirtualOrderManager();
        const matchingEngine = new VirtualMatchingEngine();

        const executionEngine = new VirtualExecutionEngine(
            orderManager,
            matchingEngine
        );

        const portfolio = new PortfolioManager({
            initialCashBalance: 10_000,
            initialAssetBalance: 0.05,
            initialAverageEntryPrice: 47_000,
            feeRate: 0.001
        });

        // Create a BUY order at $47,000.
        orderManager.createOrder({
            side: "BUY",
            price: 47_000,
            quantity: 0.001
        });

        // A SELL-aggressor trade at $46,990 can match our BUY order.
        const fills = await executionEngine.processTrade({
            price: 46_990,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: 1_700_000_000_000
        });

        expect(fills).toHaveLength(1);

        // Pass the generated fill to the portfolio manager.
        for (const fill of fills) {
            portfolio.processFill(fill);
        }

        const state = portfolio.getState();

        expect(state.assetBalance).toBeCloseTo(0.051);
        expect(state.cashBalance).toBeCloseTo(9_952.953);
        expect(state.totalFees).toBeCloseTo(0.047);
    });

    it("should update portfolio balances after a SELL fill", async () => {
        const orderManager = new VirtualOrderManager();
        const matchingEngine = new VirtualMatchingEngine();

        const executionEngine = new VirtualExecutionEngine(
            orderManager,
            matchingEngine
        );

        const portfolio = new PortfolioManager({
            initialCashBalance: 10_000,
            initialAssetBalance: 0.05,
            initialAverageEntryPrice: 47_000,
            feeRate: 0.001
        });

        // Create a SELL order at $47,100.
        orderManager.createOrder({
            side: "SELL",
            price: 47_100,
            quantity: 0.001
        });

        // A BUY-aggressor trade at $47,110 can match our SELL order.
        const fills = await executionEngine.processTrade({
            price: 47_110,
            quantity: 0.001,
            aggressorSide: "BUY",
            timestamp: 1_700_000_000_000
        });

        expect(fills).toHaveLength(1);

        for (const fill of fills) {
            portfolio.processFill(fill);
        }

        const state = portfolio.getState();

        expect(state.assetBalance).toBeCloseTo(0.049);
        expect(state.cashBalance).toBeCloseTo(10_047.0529);
        expect(state.realizedPnL).toBeCloseTo(0.0529);
    });
});

