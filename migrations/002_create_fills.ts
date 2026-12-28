import type { MigrationBuilder } from "node-pg-migrate";

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.createTable("fills", {
        id: {
            type: "uuid",
            primaryKey: true,
            notNull: true
        },
        order_id: {
            type: "uuid",
            notNull: true,
            references: "orders(id)",
            onDelete: "RESTRICT"
        },
        side: {
            type: "varchar(4)",
            notNull: true
        },
        price: {
            type: "numeric(20,8)",
            notNull: true
        },
        quantity: {
            type: "numeric(20,8)",
            notNull: true
        },
        executed_at: {
            type: "timestamptz",
            notNull: true
        }
    });

    pgm.addConstraint("fills", "fills_side_check", {
        check: "side IN ('BUY', 'SELL')"
    });

    pgm.addConstraint("fills", "fills_price_check", {
        check: "price > 0"
    });

    pgm.addConstraint("fills", "fills_quantity_check", {
        check: "quantity > 0"
    });

    pgm.createIndex("fills", "order_id", {
        name: "idx_fills_order_id"
    });
}

export function down(pgm: MigrationBuilder): void {
    pgm.dropTable("fills");
}