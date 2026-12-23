import { describe, it, expect } from "vitest";
import { calculateQuotes } from "../src/strategy/quote-calculator.js";
import type { StrategyConfig } from "../src/strategy/types.js";

describe("calculateQuotes", () => {

    const config: StrategyConfig = {
        targetSpreadBps: 20,
        quoteQuantity: 0.001,
        tickSize: 0.01
    };

    it("should calculate symmetric bid and ask quotes", () => {
        const result = calculateQuotes(100000, config);

        expect(result).toEqual({
            bidPrice: 99900,
            askPrice: 100100,
            bidQuantity: 0.001,
            askQuantity: 0.001
        });
    });

  it("should round bid down and ask up to tick size", () => {
    const result = calculateQuotes(100000.03, config);

    const bidTicks = result.bidPrice / config.tickSize;
    const askTicks = result.askPrice / config.tickSize;

    expect(bidTicks).toBeCloseTo(Math.round(bidTicks), 8);
    expect(askTicks).toBeCloseTo(Math.round(askTicks), 8);
});

    it("should reject an invalid mid price", () => {
        expect(() => calculateQuotes(0, config)).toThrow();
    });

    it("should reject a negative target spread", () => {
        expect(() =>
            calculateQuotes(100000, {
                ...config,
                targetSpreadBps: -20
            })
        ).toThrow();
    });

    it("should reject an invalid quote quantity", () => {
        expect(() =>
            calculateQuotes(100000, {
                ...config,
                quoteQuantity: 0
            })
        ).toThrow();
    });

    it("should reject an invalid tick size", () => {
        expect(() =>
            calculateQuotes(100000, {
                ...config,
                tickSize: 0
            })
        ).toThrow();
    });
});