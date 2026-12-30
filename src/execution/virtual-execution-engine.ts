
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

    async processTrade(
        trade: MarketTrade,
        beforeCommit?: (
            fills: VirtualFill[],
            updatedOrders: VirtualOrder[]
        ) => Promise<void>
    ): Promise<VirtualFill[]> {
        this.validateTrade(trade);

        const activeOrders = this.orderManager
            .getAllOrders()
            .filter(
                order =>
                    order.status === "OPEN" ||
                    order.status === "PARTIALLY_FILLED"
            );

        const eligibleOrders = activeOrders.filter(order => {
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
        const updatedOrders: VirtualOrder[] = [];

        for (const order of eligibleOrders) {
            if (remainingTradeQuantity <= 0) {
                break;
            }

            const availableTrade: MarketTrade = {
                ...trade,
                quantity: remainingTradeQuantity
            };

            // The order is a local copy, not yet committed.
            const fill = this.matchingEngine.matchTrade(
                order,
                availableTrade
            );

            if (fill === null) {
                continue;
            }

            updatedOrders.push(order);
            newFills.push(fill);

            remainingTradeQuantity = Number(
                (remainingTradeQuantity - fill.quantity).toFixed(8)
            );
        }

        // Allow portfolio processing and database persistence
        // before committing the proposed execution changes.
        if (beforeCommit) {
            await beforeCommit(newFills, updatedOrders);
        }

        // Commit matched orders after successful processing.
        for (const order of updatedOrders) {
            this.orderManager.updateOrder(order);
        }

        this.fills.push(...newFills);

        return newFills;
    }

    getAllFills(): VirtualFill[] {
        return this.fills.map(fill => ({ ...fill }));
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

    restoreFills(fills: VirtualFill[]): void {
        this.fills = fills.map(fill => ({ ...fill }));
    }
}
