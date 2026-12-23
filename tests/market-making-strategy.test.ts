
import { describe, it, expect } from "vitest";

import { MarketMakingStrategy } from "../src/strategy/market-making-strategy.js";

import type {
    StrategyConfig,
    InventoryConfig
} from "../src/strategy/types.js";

describe("MarketMakingStrategy", () => {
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

    it("should generate symmetric quotes when inventory is at target", () => {
        const result = strategy.generateQuote(100000, 0.05);

        expect(result).toEqual({
            bidPrice: 99900,
            askPrice: 100100,
            bidQuantity: 0.001,
            askQuantity: 0.001
        });
    });

    it("should shift quotes down when inventory is above target", () => {
        const result = strategy.generateQuote(100000, 0.08);

        expect(result).toEqual({
            bidPrice: 99870,
            askPrice: 100070,
            bidQuantity: 0.001,
            askQuantity: 0.001
        });
    });

    it("should shift quotes up when inventory is below target", () => {
        const result = strategy.generateQuote(100000, 0.02);

        expect(result).toEqual({
            bidPrice: 99930,
            askPrice: 100130,
            bidQuantity: 0.001,
            askQuantity: 0.001
        });
    });
});
