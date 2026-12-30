import type { MigrationBuilder } from "node-pg-migrate";

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.addColumns("simulations", {
        initial_cash_balance: {
            type: "numeric(20, 8)",
            notNull: true,
            default: 10000
        },
        initial_asset_balance: {
            type: "numeric(20, 8)",
            notNull: true,
            default: 0.05
        },
        initial_average_entry_price: {
            type: "numeric(20, 8)",
            notNull: true,
            default: 90000
        },
        fee_rate: {
            type: "numeric(12, 8)",
            notNull: true,
            default: 0.001
        }
    });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.dropColumns("simulations", [
        "initial_cash_balance",
        "initial_asset_balance",
        "initial_average_entry_price",
        "fee_rate"
    ]);
}