
import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
    pgm.addColumn("orders", {
        updated_at: {
            type: "timestamptz",
            notNull: true,
            default: pgm.func("NOW()")
        }
    });
}

export function down(pgm: MigrationBuilder): void {
    pgm.dropColumn("orders", "updated_at");
}

