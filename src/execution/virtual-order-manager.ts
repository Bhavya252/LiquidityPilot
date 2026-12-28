
import { randomUUID } from "node:crypto";

import type {
    CreateOrderRequest,
    VirtualOrder
} from "./order-types.js";

export class VirtualOrderManager {
    private orders: Map<string, VirtualOrder> = new Map();

    createOrder(request: CreateOrderRequest): VirtualOrder {
        // Validate order side.
        if (
            request.side !== "BUY" &&
            request.side !== "SELL"
        ) {
            throw new Error("Invalid order side.");
        }

        // Validate price.
        if (
            !Number.isFinite(request.price) ||
            request.price <= 0
        ) {
            throw new Error("Order price must be positive and finite.");
        }

        // Validate quantity.
        if (
            !Number.isFinite(request.quantity) ||
            request.quantity <= 0
        ) {
            throw new Error("Order quantity must be positive and finite.");
        }

        const now = Date.now();

        const order: VirtualOrder = {
            id: randomUUID(),
            side: request.side,
            price: request.price,
            quantity: request.quantity,
            filledQuantity: 0,
            remainingQuantity: request.quantity,
            status: "OPEN",
            createdAt: now,
            updatedAt: now
        };

        this.orders.set(order.id, order);

        return { ...order };
    }

    getOrder(orderId: string): VirtualOrder | null {
        const order = this.orders.get(orderId);

        if (!order) {
            return null;
        }

        return { ...order };
    }

    getAllOrders(): VirtualOrder[] {
        return Array.from(this.orders.values()).map(
            (order) => ({ ...order })
        );
    }

    cancelOrder(orderId: string): VirtualOrder {
        const order = this.orders.get(orderId);

        if (!order) {
            throw new Error("Order not found.");
        }

        if (
            order.status === "FILLED" ||
            order.status === "CANCELLED"
        ) {
            throw new Error(
                `Cannot cancel an order with status ${order.status}.`
            );
        }

        order.status = "CANCELLED";
        order.updatedAt = Date.now();

        return { ...order };
    }


    updateOrder(order: VirtualOrder): void {
        const existingOrder = this.orders.get(order.id);

        if (!existingOrder) {
            throw new Error("Order not found.");
        }

        this.orders.set(order.id, { ...order });
    }
        createCheckpoint(): VirtualOrder[] {
        return this.getAllOrders();
    }

    restoreCheckpoint(orders: VirtualOrder[]): void {
        this.orders.clear();

        for (const order of orders) {
            this.orders.set(order.id, { ...order });
        }
    }
}
