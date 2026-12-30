
import { MarketMakingStrategy } from "../strategy/market-making-strategy.js";

import { VirtualOrderManager } from "./virtual-order-manager.js";
import { VirtualExecutionEngine } from "./virtual-execution-engine.js";

import { PortfolioManager } from "../portfolio/portfolio-manager.js";
import { RiskManager } from "../risk/risk-manager.js";

import { ExecutionPersistenceService } from "../database/services/execution-persistence.service.js";

import type {
    OrderSide,
    VirtualOrder,
    VirtualFill,
    MarketTrade
} from "./order-types.js";

export class StrategyExecutionCoordinator {
    private lastMidPrice: number | null = null;

    // Serialize every operation that can change orders or execution state.
    private executionQueue: Promise<void> = Promise.resolve();

    constructor(
        private readonly strategy: MarketMakingStrategy,
        private readonly orderManager: VirtualOrderManager,
        private readonly executionEngine: VirtualExecutionEngine,
        private readonly simulationId: string,
        private readonly persistenceService: ExecutionPersistenceService,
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

        if (!simulationId.trim()) {
            throw new Error("Simulation ID is required.");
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

    async updateQuotes(
        midPrice: number,
        currentInventory: number
    ): Promise<{
        buyOrder: VirtualOrder | null;
        sellOrder: VirtualOrder | null;
    }> {
        return this.runExclusive(() =>
            this.executeQuoteUpdate(midPrice, currentInventory)
        );
    }

    private async executeQuoteUpdate(
        midPrice: number,
        currentInventory: number
    ): Promise<{
        buyOrder: VirtualOrder | null;
        sellOrder: VirtualOrder | null;
    }> {
        const orderCheckpoint = this.orderManager.createCheckpoint();

        const cancelledOrders: VirtualOrder[] = [];
        const newOrders: VirtualOrder[] = [];

        this.lastMidPrice = midPrice;

        try {
            const quote = this.strategy.generateQuote(
                midPrice,
                currentInventory
            );

            const buyOrder = this.reconcileOrder(
                "BUY",
                quote.bidPrice,
                quote.bidQuantity,
                cancelledOrders,
                newOrders
            );

            const sellOrder = this.reconcileOrder(
                "SELL",
                quote.askPrice,
                quote.askQuantity,
                cancelledOrders,
                newOrders
            );

            await this.persistenceService.persistOrderChanges(
                this.simulationId,
                cancelledOrders,
                newOrders
            );

            return { buyOrder, sellOrder };
        } catch (error) {
            this.orderManager.restoreCheckpoint(orderCheckpoint);
            throw error;
        }
    }

    async processTrade(
        trade: MarketTrade
    ): Promise<VirtualFill[]> {
        return this.runExclusive(() =>
            this.executionEngine.processTrade(
                trade,
                async (fills, updatedOrders) => {
                    if (fills.length === 0) {
                        return;
                    }

                    const portfolioCheckpoint =
                        this.portfolioManager?.createCheckpoint();

                    try {
                        this.portfolioManager?.processFills(fills);

                        await this.persistenceService.persistExecution(
                            this.simulationId,
                            fills,
                            updatedOrders
                        );
                    } catch (error) {
                        if (portfolioCheckpoint) {
                            this.portfolioManager?.restoreCheckpoint(
                                portfolioCheckpoint
                            );
                        }

                        throw error;
                    }
                }
            )
        );
    }

    /**
     * Quote updates and trade processing share this queue.
     * Each operation completes its database persistence before
     * the next operation begins.
     */
    private runExclusive<T>(operation: () => Promise<T>): Promise<T> {
        const task = this.executionQueue.then(operation);

        // Keep the queue usable even if an operation fails.
        this.executionQueue = task.then(
            () => undefined,
            () => undefined
        );

        return task;
    }

    getAllOrders(): VirtualOrder[] {
        return this.orderManager.getAllOrders();
    }

    getAllFills(): VirtualFill[] {
        return this.executionEngine.getAllFills();
    }

    private reconcileOrder(
        side: OrderSide,
        price: number,
        quantity: number,
        cancelledOrders: VirtualOrder[],
        newOrders: VirtualOrder[]
    ): VirtualOrder | null {
        const activeOrders = this.orderManager
            .getAllOrders()
            .filter(
                order =>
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

        if (this.portfolioManager && this.riskManager) {
            if (this.lastMidPrice === null) {
                throw new Error(
                    "A market price is required before risk evaluation."
                );
            }

            const portfolioSnapshot =
                this.portfolioManager.getSnapshot(this.lastMidPrice);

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

                return existingOrder ?? null;
            }
        }

        for (const order of activeOrders) {
            const cancelledOrder =
                this.orderManager.cancelOrder(order.id);

            cancelledOrders.push(cancelledOrder);
        }

        const createdOrder = this.orderManager.createOrder({
            side,
            price,
            quantity
        });

        newOrders.push(createdOrder);

        return createdOrder;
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
                order =>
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
