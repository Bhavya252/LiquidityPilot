
import { VirtualOrderManager } from "./virtual-order-manager.js";
import { VirtualMatchingEngine } from "./virtual-matching-engine.js";

import type {
    MarketTrade,
    VirtualFill,
    VirtualOrder
} from "./order-types.js";

export class VirtualExecutionEngine {
    private fills: VirtualFill[] = [];

    constructor(
        private readonly orderManager: VirtualOrderManager,
        private readonly matchingEngine: VirtualMatchingEngine
    ) {}

    processTrade(trade: MarketTrade): VirtualFill[] {
        this.validateTrade(trade);

        // Get all currently active orders.
        const activeOrders = this.orderManager
            .getAllOrders()
            .filter(
                (order) =>
                    order.status === "OPEN" ||
                    order.status === "PARTIALLY_FILLED"
            );

        // Only orders on the opposite side of the aggressor can match.
        const eligibleOrders = activeOrders.filter((order) => {
            return (
                (trade.aggressorSide === "SELL" && order.side === "BUY") ||
                (trade.aggressorSide === "BUY" && order.side === "SELL")
            );
        });

        // Apply price-time priority.
        eligibleOrders.sort((a, b) => {
            if (a.price !== b.price) {
                return a.side === "BUY"
                    ? b.price - a.price
                    : a.price - b.price;
            }

            return a.createdAt - b.createdAt;
        });

        let remainingTradeQuantity = trade.quantity;

        const newFills: VirtualFill[] = [];

        for (const order of eligibleOrders) {
            if (remainingTradeQuantity <= 0) {
                break;
            }

            // Give the matching engine only the unallocated trade quantity.
            const availableTrade: MarketTrade = {
                ...trade,
                quantity: remainingTradeQuantity
            };

            const fill = this.matchingEngine.matchTrade(
                order,
                availableTrade
            );

            if (fill === null) {
                continue;
            }

            // Save the updated order in the manager.
            this.orderManager.updateOrder(order);

            // Record the fill.
            this.fills.push(fill);
            newFills.push(fill);

            // Prevent the same market volume from being reused.
            remainingTradeQuantity = Number(
                (
                    remainingTradeQuantity - fill.quantity
                ).toFixed(8)
            );
        }

        return newFills;
    }

    getAllFills(): VirtualFill[] {
        return this.fills.map((fill) => ({ ...fill }));
    }

    private validateTrade(trade: MarketTrade): void {
        if (
            !Number.isFinite(trade.price) ||
            trade.price <= 0 ||
            !Number.isFinite(trade.quantity) ||
            trade.quantity <= 0 ||
            !Number.isFinite(trade.timestamp) ||
            trade.timestamp < 0 ||
            (
                trade.aggressorSide !== "BUY" &&
                trade.aggressorSide !== "SELL"
            )
        ) {
            throw new Error("Invalid market trade.");
        }
    }
}
