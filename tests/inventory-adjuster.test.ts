import { describe, it, expect } from "vitest";
import { adjustQuotesForInventory } from "../src/strategy/inventory-adjuster.js";
import type { Quote, InventoryConfig } from "../src/strategy/types.js";

describe("adjustQuotesForInventory", () => {

    const baseQuote: Quote = {
        bidPrice: 99900,
        askPrice: 100100,
        bidQuantity: 0.001,
        askQuantity: 0.001
    };

    const config: InventoryConfig = {
        targetInventory: 0.05,
        maxInventoryDeviation: 0.10,
        maxInventorySkewBps: 10
    };

    it("should lower both quotes when inventory is above target", () => {
        const result = adjustQuotesForInventory(
            baseQuote,
            0.08,
            100000,
            0.01,
            config
        );

        expect(result.bidPrice).toBe(99870);
        expect(result.askPrice).toBe(100070);
    });

    it("should raise both quotes when inventory is below target", () => {
        const result = adjustQuotesForInventory(
            baseQuote,
            0.02,
            100000,
            0.01,
            config
        );

        expect(result.bidPrice).toBe(99930);
        expect(result.askPrice).toBe(100130);
    });

    it("should keep quotes unchanged at target inventory", () => {
        const result = adjustQuotesForInventory(
            baseQuote,
            0.05,
            100000,
            0.01,
            config
        );

        expect(result).toEqual(baseQuote);
    });

    it("should cap the skew at the maximum configured value", () => {
        const result = adjustQuotesForInventory(
            baseQuote,
            0.25,
            100000,
            0.01,
            config
        );

        expect(result.bidPrice).toBe(99800);
        expect(result.askPrice).toBe(100000);
    });

    it("should preserve the quoted quantities", () => {
        const result = adjustQuotesForInventory(
            baseQuote,
            0.08,
            100000,
            0.01,
            config
        );

        expect(result.bidQuantity).toBe(0.001);
        expect(result.askQuantity).toBe(0.001);
    });

    it("should reject invalid inventory", () => {
        expect(() =>
            adjustQuotesForInventory(
                baseQuote,
                Number.NaN,
                100000,
                0.01,
                config
            )
        ).toThrow();
    });
});