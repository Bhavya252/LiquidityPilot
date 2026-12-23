
import { describe, it, expect, beforeEach } from "vitest";

import { VirtualOrderManager } from "../src/execution/virtual-order-manager.js";

describe("VirtualOrderManager", () => {
    let orderManager: VirtualOrderManager;

    beforeEach(() => {
        orderManager = new VirtualOrderManager();
    });

    it("should create a BUY order", () => {
        const order = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        expect(order.side).toBe("BUY");
        expect(order.price).toBe(99900);
        expect(order.quantity).toBe(0.001);
        expect(order.filledQuantity).toBe(0);
        expect(order.remainingQuantity).toBe(0.001);
        expect(order.status).toBe("OPEN");
        expect(order.id).toBeTruthy();
    });

    it("should create a SELL order", () => {
        const order = orderManager.createOrder({
            side: "SELL",
            price: 100100,
            quantity: 0.001
        });

        expect(order.side).toBe("SELL");
        expect(order.status).toBe("OPEN");
    });

    it("should generate unique order IDs", () => {
        const firstOrder = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        const secondOrder = orderManager.createOrder({
            side: "SELL",
            price: 100100,
            quantity: 0.001
        });

        expect(firstOrder.id).not.toBe(secondOrder.id);
    });

    it("should retrieve an existing order", () => {
        const createdOrder = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        const retrievedOrder = orderManager.getOrder(
            createdOrder.id
        );

        expect(retrievedOrder).toEqual(createdOrder);
    });

    it("should return null for an unknown order ID", () => {
        expect(
            orderManager.getOrder("unknown-id")
        ).toBeNull();
    });

    it("should return all stored orders", () => {
        orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        orderManager.createOrder({
            side: "SELL",
            price: 100100,
            quantity: 0.001
        });

        expect(orderManager.getAllOrders()).toHaveLength(2);
    });

    it("should cancel an open order", () => {
        const order = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        const cancelledOrder = orderManager.cancelOrder(order.id);

        expect(cancelledOrder.status).toBe("CANCELLED");
        expect(cancelledOrder.remainingQuantity).toBe(0.001);
    });

    it("should reject cancellation of an already cancelled order", () => {
        const order = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        orderManager.cancelOrder(order.id);

        expect(() => {
            orderManager.cancelOrder(order.id);
        }).toThrow("Cannot cancel an order with status CANCELLED.");
    });

    it("should reject cancellation of an unknown order", () => {
        expect(() => {
            orderManager.cancelOrder("unknown-id");
        }).toThrow("Order not found.");
    });

    it("should reject zero or negative prices", () => {
        expect(() => {
            orderManager.createOrder({
                side: "BUY",
                price: 0,
                quantity: 0.001
            });
        }).toThrow("Order price must be positive and finite.");

        expect(() => {
            orderManager.createOrder({
                side: "BUY",
                price: -100,
                quantity: 0.001
            });
        }).toThrow("Order price must be positive and finite.");
    });

    it("should reject zero or negative quantities", () => {
        expect(() => {
            orderManager.createOrder({
                side: "BUY",
                price: 99900,
                quantity: 0
            });
        }).toThrow("Order quantity must be positive and finite.");

        expect(() => {
            orderManager.createOrder({
                side: "BUY",
                price: 99900,
                quantity: -0.001
            });
        }).toThrow("Order quantity must be positive and finite.");
    });

    it("should return copies instead of exposing stored orders", () => {
        const order = orderManager.createOrder({
            side: "BUY",
            price: 99900,
            quantity: 0.001
        });

        order.status = "CANCELLED";

        const storedOrder = orderManager.getOrder(order.id);

        expect(storedOrder?.status).toBe("OPEN");
    });
});
