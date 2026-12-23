
import { MarketMakingStrategy } from "../strategy/market-making-strategy.js";

import { VirtualOrderManager } from "./virtual-order-manager.js";
import { VirtualExecutionEngine } from "./virtual-execution-engine.js";

import type {
    OrderSide,
    VirtualOrder
} from "./order-types.js";

export class StrategyExecutionCoordinator {
    constructor(
        private readonly strategy: MarketMakingStrategy,
        private readonly orderManager: VirtualOrderManager,
        private readonly executionEngine: VirtualExecutionEngine
    ) {}

    updateQuotes(
        midPrice: number,
        currentInventory: number
    ): { buyOrder: VirtualOrder; sellOrder: VirtualOrder } {

        // Step 1: Generate the latest strategy quote.
        const quote = this.strategy.generateQuote(
            midPrice,
            currentInventory
        );

        // Step 2: Reconcile the BUY order.
        const buyOrder = this.reconcileOrder(
            "BUY",
            quote.bidPrice,
            quote.bidQuantity
        );

        // Step 3: Reconcile the SELL order.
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
        return this.executionEngine.processTrade(trade);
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
    ): VirtualOrder {

        // Find active orders on the requested side.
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

        // Keep an existing order if its quote is still valid.
        const existingOrder = activeOrders[0];

        if (
        activeOrders.length === 1 &&
        existingOrder !== undefined &&
        existingOrder.price === price &&
        existingOrder.quantity === quantity
        ) {
        return existingOrder;
        }

        // Cancel outdated or duplicate active orders.
        for (const order of activeOrders) {
            this.orderManager.cancelOrder(order.id);
        }

        // Create the replacement order.
        return this.orderManager.createOrder({
            side,
            price,
            quantity
        });
    }
}
