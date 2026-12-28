
import type { PoolClient } from "pg";

import type {
    VirtualOrder,
    OrderStatus
} from "../../execution/order-types.js";

export enum OrderSide {
    BUY = "BUY",
    SELL = "SELL"
}

export interface OrderRecord {
    id: string;
    simulation_id: string;
    side: OrderSide;
    price: string;
    quantity: string;
    filled_quantity: string;
    status: OrderStatus;
    created_at: Date;
    updated_at: Date;
}

export class OrderRepository {
    async createOrder(
        order: VirtualOrder,
        simulationId: string,
        client: PoolClient
    ): Promise<OrderRecord> {
        const query = `
            INSERT INTO orders (
                id,
                simulation_id,
                side,
                price,
                quantity,
                filled_quantity,
                status,
                created_at,
                updated_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING *;
        `;

        const values = [
            order.id,
            simulationId,
            order.side,
            order.price,
            order.quantity,
            order.filledQuantity,
            order.status,
            new Date(order.createdAt),
            new Date(order.updatedAt)
        ];

        const result = await client.query<OrderRecord>(
            query,
            values
        );

        const savedOrder = result.rows[0];

        if (!savedOrder) {
            throw new Error("Failed to create order.");
        }

        return savedOrder;
    }

    async findById(
        id: string,
        client: PoolClient
    ): Promise<OrderRecord | null> {
        const query = `
            SELECT *
            FROM orders
            WHERE id = $1;
        `;

        const result = await client.query<OrderRecord>(
            query,
            [id]
        );

        return result.rows[0] ?? null;
    }

    async updateOrder(
        order: VirtualOrder,
        client: PoolClient
    ): Promise<OrderRecord> {
        const query = `
            UPDATE orders
            SET filled_quantity = $1,
                status = $2,
                updated_at = $3
            WHERE id = $4
            RETURNING *;
        `;

        const values = [
            order.filledQuantity,
            order.status,
            new Date(order.updatedAt),
            order.id
        ];

        const result = await client.query<OrderRecord>(
            query,
            values
        );

        const updatedOrder = result.rows[0];

        if (!updatedOrder) {
            throw new Error("Order not found in database.");
        }

        return updatedOrder;
    }
}

