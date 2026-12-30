
import type { PoolClient } from "pg";
import type { VirtualFill } from "../../execution/order-types.js";

export interface FillRecord {
    id: string;
    order_id: string;
    side: "BUY" | "SELL";
    price: string;
    quantity: string;
    executed_at: Date;
}

export class FillRepository {
    async createFill(
        fill: VirtualFill,
        client: PoolClient
    ): Promise<FillRecord> {
        const query = `
            INSERT INTO fills (
                id,
                order_id,
                side,
                price,
                quantity,
                executed_at
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *;
        `;

        const values = [
            fill.id,
            fill.orderId,
            fill.side,
            fill.price,
            fill.quantity,
            new Date(fill.timestamp)
        ];

        const result = await client.query<FillRecord>(
            query,
            values
        );

        const savedFill = result.rows[0];

        if (!savedFill) {
            throw new Error("Failed to save fill.");
        }

        return savedFill;
    }

    async findByOrderIds(
    orderIds: string[],
    client: PoolClient
): Promise<FillRecord[]> {
    if (orderIds.length === 0) {
        return [];
    }

    const query = `
        SELECT *
        FROM fills
        WHERE order_id = ANY($1::uuid[])
        ORDER BY executed_at ASC, id ASC;
    `;

    const result = await client.query<FillRecord>(
        query,
        [orderIds]
    );

    return result.rows;
}
}
