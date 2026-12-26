
import { MarketMakingStrategy } from "../strategy/market-making-strategy.js";

import { VirtualOrderManager } from "./virtual-order-manager.js";
import { VirtualExecutionEngine } from "./virtual-execution-engine.js";

import { PortfolioManager } from "../portfolio/portfolio-manager.js";
import { RiskManager } from "../risk/risk-manager.js";

import type {
    OrderSide,
    VirtualOrder
} from "./order-types.js";

export class StrategyExecutionCoordinator {
    private lastMidPrice: number | null = null;

    constructor(
        private readonly strategy: MarketMakingStrategy,
        private readonly orderManager: VirtualOrderManager,
        private readonly executionEngine: VirtualExecutionEngine,
        private readonly minimumPriceChange: number = 0.5,
        private readonly portfolioManager?: PortfolioManager,
        private readonly riskManager?: RiskManager
    ) {
        if (
            !Number.isFinite(minimumPriceChange) ||
            minimumPriceChange < 0
        ) {
            throw new Error(
                "Minimum price change must be a non-negative finite number."
            );
        }

        if (
            (portfolioManager && !riskManager) ||
            (!portfolioManager && riskManager)
        ) {
            throw new Error(
                "PortfolioManager and RiskManager must be provided together."
            );
        }
    }

    updateQuotes(
        midPrice: number,
        currentInventory: number
    ): {
        buyOrder: VirtualOrder | null;
        sellOrder: VirtualOrder | null;
    } {
        this.lastMidPrice = midPrice;

        const quote = this.strategy.generateQuote(
            midPrice,
            currentInventory
        );

        const buyOrder = this.reconcileOrder(
            "BUY",
            quote.bidPrice,
            quote.bidQuantity
        );

        const sellOrder = this.reconcileOrder(
            "SELL",
            quote.askPrice,
            quote.askQuantity
        );

        return { buyOrder, sellOrder };
    }

    processTrade(
    trade: Parameters<VirtualExecutionEngine["processTrade"]>[0]
) {
    return this.executionEngine.processTrade(
        trade,
        fills => {
            this.portfolioManager?.processFills(fills);
        }
    );
}
    getAllOrders(): VirtualOrder[] {
        return this.orderManager.getAllOrders();
    }

    getAllFills() {
        return this.executionEngine.getAllFills();
    }

    private reconcileOrder(
        side: OrderSide,
        price: number,
        quantity: number
    ): VirtualOrder | null {
        const activeOrders = this.orderManager
            .getAllOrders()
            .filter(
                (order) =>
                    order.side === side &&
                    (
                        order.status === "OPEN" ||
                        order.status === "PARTIALLY_FILLED"
                    )
            );

        const existingOrder = activeOrders[0];

        if (
            activeOrders.length === 1 &&
            existingOrder !== undefined
        ) {
            const priceDifference = Math.abs(
                existingOrder.price - price
            );

            const quantityUnchanged =
                existingOrder.quantity === quantity;

            if (
                priceDifference < this.minimumPriceChange &&
                quantityUnchanged
            ) {
                return existingOrder;
            }
        }

        // Check risk before cancelling any existing orders.
        if (this.portfolioManager && this.riskManager) {
            if (this.lastMidPrice === null) {
                throw new Error(
                    "A market price is required before risk evaluation."
                );
            }

            const portfolioSnapshot =
                this.portfolioManager.getSnapshot(this.lastMidPrice);

            // Exclude orders on the side being replaced.
            // Their reservations will be released if this quote is approved.
            const reservations = this.calculateReservations(side);

            const decision = this.riskManager.evaluateOrder(
                { side, price, quantity },
                portfolioSnapshot,
                {
                    buyQuantity: reservations.buyQuantity,
                    sellQuantity: reservations.sellQuantity
                },
                reservations.reservedCash
            );

            if (!decision.approved) {
                console.warn(
                    `Risk rejected ${side} quote: ${decision.reason}`
                );

                // Keep the existing quote if one is already active.
                return existingOrder ?? null;
            }
        }

        // Only cancel old orders after the replacement is approved.
        for (const order of activeOrders) {
            this.orderManager.cancelOrder(order.id);
        }

        return this.orderManager.createOrder({
            side,
            price,
            quantity
        });
    }

    private calculateReservations(
        excludedSide: OrderSide
    ): {
        buyQuantity: number;
        sellQuantity: number;
        reservedCash: number;
    } {
        const activeOrders = this.orderManager
            .getAllOrders()
            .filter(
                (order) =>
                    order.side !== excludedSide &&
                    (
                        order.status === "OPEN" ||
                        order.status === "PARTIALLY_FILLED"
                    )
            );

        let buyQuantity = 0;
        let sellQuantity = 0;
        let reservedCash = 0;

        const feeRate = this.riskManager?.getFeeRate() ?? 0;

        for (const order of activeOrders) {
            if (order.side === "BUY") {
                buyQuantity += order.remainingQuantity;

                reservedCash +=
                    order.price *
                    order.remainingQuantity *
                    (1 + feeRate);
            } else {
                sellQuantity += order.remainingQuantity;
            }
        }

        return {
            buyQuantity,
            sellQuantity,
            reservedCash
        };
    }
}
