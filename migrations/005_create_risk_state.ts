
import type { MigrationBuilder } from "node-pg-migrate";

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.createTable("risk_state", {
        simulation_id: {
            type: "uuid",
            primaryKey: true,
            notNull: true,
            references: "simulations(id)",
            onDelete: "CASCADE"
        },
        trading_halted: {
            type: "boolean",
            notNull: true,
            default: false
        },
        halt_reason: {
            type: "text",
            notNull: false
        },
        daily_starting_equity: {
            type: "numeric(20, 8)",
            notNull: true
        },
        current_equity: {
            type: "numeric(20, 8)",
            notNull: true
        },
        daily_loss: {
            type: "numeric(20, 8)",
            notNull: true,
            default: 0
        },
        updated_at: {
            type: "timestamptz",
            notNull: true,
            default: pgm.func("NOW()")
        }
    });
}

export async function down(pgm: MigrationBuilder): Promise<void> {
    pgm.dropTable("risk_state");
}
