import type { PoolClient } from "pg";

import type { VirtualOrder, OrderStatus } from "../../execution/order-types.js";

export enum OrderSide {
  BUY = "BUY",
  SELL = "SELL",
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
    client: PoolClient,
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
      new Date(order.updatedAt),
    ];

    const result = await client.query<OrderRecord>(query, values);

    const savedOrder = result.rows[0];

    if (!savedOrder) {
      throw new Error("Failed to create order.");
    }

    return savedOrder;
  }

  async findById(id: string, client: PoolClient): Promise<OrderRecord | null> {
    const query = `
            SELECT *
            FROM orders
            WHERE id = $1;
        `;

    const result = await client.query<OrderRecord>(query, [id]);

    return result.rows[0] ?? null;
  }

  async updateOrder(
    order: VirtualOrder,
    simulationId: string,
    client: PoolClient,
  ): Promise<OrderRecord> {
    const query = `
        UPDATE orders
        SET filled_quantity = $1,
            status = $2,
            updated_at = $3
        WHERE id = $4
          AND simulation_id = $5
        RETURNING *;
    `;

    const values = [
      order.filledQuantity,
      order.status,
      new Date(order.updatedAt),
      order.id,
      simulationId,
    ];

    const result = await client.query<OrderRecord>(query, values);

    const updatedOrder = result.rows[0];

    if (!updatedOrder) {
      throw new Error(
        `Order ${order.id} was not found in simulation ${simulationId}.`,
      );
    }

    return updatedOrder;
  }

  async findBySimulationId(
    simulationId: string,
    client: PoolClient,
  ): Promise<OrderRecord[]> {
    const query = `
        SELECT *
        FROM orders
        WHERE simulation_id = $1
        ORDER BY created_at ASC;
    `;

    const result = await client.query<OrderRecord>(query, [simulationId]);

    return result.rows;
  }

  async cancelOrder(
  orderId: string,
  simulationId: string,
  updatedAt: number,
  client: PoolClient,
): Promise<OrderRecord> {
  const result = await client.query<OrderRecord>(
    `
      UPDATE orders
      SET status = 'CANCELLED',
          updated_at = $1
      WHERE id = $2
        AND simulation_id = $3
        AND status IN ('OPEN', 'PARTIALLY_FILLED')
      RETURNING *;
    `,
    [new Date(updatedAt), orderId, simulationId],
  );

  if (result.rows[0]) {
    return result.rows[0];
  }

  const existing = await client.query<OrderRecord>(
    `
      SELECT *
      FROM orders
      WHERE id = $1 AND simulation_id = $2;
    `,
    [orderId, simulationId],
  );

  const order = existing.rows[0];

  if (!order) {
    throw new Error(
      `Order ${orderId} was not found in simulation ${simulationId}.`,
    );
  }

  if (order.status === 'FILLED' || order.status === 'CANCELLED') {
    return order;
  }

  throw new Error(`Could not cancel order ${orderId}: unexpected status.`);
}
}
