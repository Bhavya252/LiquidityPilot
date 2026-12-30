
import { randomUUID } from "node:crypto";

import type {
    VirtualOrder,
    VirtualFill,
    MarketTrade
} from "./order-types.js";

const QUANTITY_PRECISION = 100_000_000;

function toUnits(quantity: number): number {
    return Math.round(quantity * QUANTITY_PRECISION);
}

function fromUnits(units: number): number {
    return units / QUANTITY_PRECISION;
}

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

        // Convert quantities into integer units to avoid
        // floating-point inconsistencies during calculations.
        const totalUnits = toUnits(order.quantity);
        const filledUnits = toUnits(order.filledQuantity);
        const tradeUnits = toUnits(trade.quantity);

        // Calculate the actual remaining order quantity.
        const remainingOrderUnits = Math.max(
            0,
            totalUnits - filledUnits
        );

        // Calculate the quantity available for this fill.
        const fillUnits = Math.min(
            remainingOrderUnits,
            tradeUnits
        );

        if (fillUnits <= 0) {
            return null;
        }

        // Calculate updated order quantities.
        const updatedFilledUnits = filledUnits + fillUnits;

        const updatedRemainingUnits = Math.max(
            0,
            totalUnits - updatedFilledUnits
        );

        // Convert quantities back into decimal numbers.
        const fillQuantity = fromUnits(fillUnits);

        order.filledQuantity = fromUnits(updatedFilledUnits);
        order.remainingQuantity = fromUnits(updatedRemainingUnits);

        // Update order status.
        order.status =
            updatedRemainingUnits === 0
                ? "FILLED"
                : "PARTIALLY_FILLED";

        order.updatedAt = Date.now();

        // Create a fill record using the exact same
        // rounded quantity applied to the order.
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
