
import { randomUUID } from "node:crypto";

import type {
    VirtualOrder,
    VirtualFill,
    MarketTrade
} from "./order-types.js";

export class VirtualMatchingEngine {

    matchTrade(
        order: VirtualOrder,
        trade: MarketTrade
    ): VirtualFill | null {

        // Ignore orders that cannot receive additional fills.
        if (
            order.status === "FILLED" ||
            order.status === "CANCELLED"
        ) {
            return null;
        }

        // Validate incoming market trade.
        if (
            !Number.isFinite(trade.price) ||
            trade.price <= 0 ||
            !Number.isFinite(trade.quantity) ||
            trade.quantity <= 0
        ) {
            throw new Error("Invalid market trade.");
        }

        // A BUY order matches an aggressive SELL trade.
        const isBuyMatch =
            order.side === "BUY" &&
            trade.aggressorSide === "SELL" &&
            trade.price <= order.price;

        // A SELL order matches an aggressive BUY trade.
        const isSellMatch =
            order.side === "SELL" &&
            trade.aggressorSide === "BUY" &&
            trade.price >= order.price;

        if (!isBuyMatch && !isSellMatch) {
            return null;
        }

        // Calculate how much quantity can be filled.
        const fillQuantity = Math.min(
            order.remainingQuantity,
            trade.quantity
        );

        if (fillQuantity <= 0) {
            return null;
        }

        // Update order quantities.
        order.filledQuantity = Number(
        (order.filledQuantity + fillQuantity).toFixed(8)
        );

        order.remainingQuantity = Number(
        (order.quantity - order.filledQuantity).toFixed(8)
        );

        // Update order status.
        order.status =
            order.remainingQuantity === 0
                ? "FILLED"
                : "PARTIALLY_FILLED";

        order.updatedAt = Date.now();

        // Create a fill record.
        const fill: VirtualFill = {
            id: randomUUID(),
            orderId: order.id,
            side: order.side,
            price: order.price,
            quantity: fillQuantity,
            timestamp: trade.timestamp
        };

        return fill;
    }
}
