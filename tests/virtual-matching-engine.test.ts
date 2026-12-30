
import { describe, it, expect } from "vitest";

import { VirtualMatchingEngine } from "../src/execution/virtual-matching-engine.js";

import type {
    VirtualOrder,
    MarketTrade
} from "../src/execution/order-types.js";

describe("VirtualMatchingEngine", () => {
    const engine = new VirtualMatchingEngine();

    function createOrder(
        side: "BUY" | "SELL",
        price: number,
        quantity: number
    ): VirtualOrder {
        return {
            id: "order-1",
            side,
            price,
            quantity,
            filledQuantity: 0,
            remainingQuantity: quantity,
            status: "OPEN",
            createdAt: Date.now(),
            updatedAt: Date.now()
        };
    }

    it("should fill a BUY order when a sell trade occurs at a lower price", () => {
        const order = createOrder("BUY", 99900, 0.001);

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        const fill = engine.matchTrade(order, trade);

        expect(fill).not.toBeNull();
        expect(fill?.quantity).toBe(0.001);
        expect(order.status).toBe("FILLED");
        expect(order.remainingQuantity).toBe(0);
    });

    it("should fill a SELL order when a buy trade occurs at a higher price", () => {
        const order = createOrder("SELL", 100100, 0.001);

        const trade: MarketTrade = {
            price: 100110,
            quantity: 0.001,
            aggressorSide: "BUY",
            timestamp: Date.now()
        };

        const fill = engine.matchTrade(order, trade);

        expect(fill).not.toBeNull();
        expect(order.status).toBe("FILLED");
        expect(order.remainingQuantity).toBe(0);
    });

    it("should not fill a BUY order when the trade price is above our limit", () => {
        const order = createOrder("BUY", 99900, 0.001);

        const trade: MarketTrade = {
            price: 99910,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        const fill = engine.matchTrade(order, trade);

        expect(fill).toBeNull();
        expect(order.status).toBe("OPEN");
    });

    it("should partially fill an order", () => {
        const order = createOrder("BUY", 99900, 0.001);

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.0004,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        const fill = engine.matchTrade(order, trade);

        expect(fill?.quantity).toBe(0.0004);
        expect(order.filledQuantity).toBe(0.0004);
        expect(order.remainingQuantity).toBeCloseTo(0.0006, 10);
        expect(order.status).toBe("PARTIALLY_FILLED");
    });

    it("should not fill more than the remaining order quantity", () => {
        const order = createOrder("BUY", 99900, 0.001);

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.002,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        const fill = engine.matchTrade(order, trade);

        expect(fill?.quantity).toBe(0.001);
        expect(order.filledQuantity).toBe(0.001);
        expect(order.remainingQuantity).toBe(0);
        expect(order.status).toBe("FILLED");
    });

    it("should not fill a cancelled order", () => {
        const order = createOrder("BUY", 99900, 0.001);
        order.status = "CANCELLED";

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        expect(engine.matchTrade(order, trade)).toBeNull();
    });

    it("should reject invalid market trade data", () => {
        const order = createOrder("BUY", 99900, 0.001);

        const trade: MarketTrade = {
            price: -10,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        };

        expect(() => engine.matchTrade(order, trade))
            .toThrow("Invalid market trade.");
    });

    it("should not match trades from the wrong aggressor side", () => {
        const order = createOrder("BUY", 99900, 0.001);

        const trade: MarketTrade = {
            price: 99890,
            quantity: 0.001,
            aggressorSide: "BUY",
            timestamp: Date.now()
        };

        expect(engine.matchTrade(order, trade)).toBeNull();
    });


it("should keep filled quantity equal to the sum of repeated fractional fills", () => {
    const order = createOrder("BUY", 99900, 0.00000002);

    const firstTrade: MarketTrade = {
        price: 99890,
        quantity: 0.000000006,
        aggressorSide: "SELL",
        timestamp: Date.now()
    };

    const secondTrade: MarketTrade = {
        price: 99890,
        quantity: 0.000000006,
        aggressorSide: "SELL",
        timestamp: Date.now()
    };

    const firstFill = engine.matchTrade(order, firstTrade);
    const secondFill = engine.matchTrade(order, secondTrade);

    const totalFillQuantity =
        (firstFill?.quantity ?? 0) +
        (secondFill?.quantity ?? 0);

    expect(order.filledQuantity).toBe(0.00000002);
    expect(order.remainingQuantity).toBe(0);
    expect(order.status).toBe("FILLED");
    expect(totalFillQuantity).toBe(order.filledQuantity);
});

it("should never fill an order beyond its original quantity", () => {
    const order = createOrder("BUY", 99900, 0.001);

    const trade: MarketTrade = {
        price: 99890,
        quantity: 0.002,
        aggressorSide: "SELL",
        timestamp: Date.now()
    };

    const fill = engine.matchTrade(order, trade);

    expect(fill?.quantity).toBe(0.001);
    expect(order.filledQuantity).toBe(order.quantity);
    expect(order.remainingQuantity).toBe(0);
});

});
