import type { MigrationBuilder } from "node-pg-migrate";

export async function up(pgm: MigrationBuilder): Promise<void> {
    pgm.sql(`
        DO $$
        BEGIN
            IF to_regclass('public.simulations') IS NULL THEN
                RAISE EXCEPTION 'Expected existing table public.simulations was not found.';
            END IF;

            IF to_regclass('public.orders') IS NULL THEN
                RAISE EXCEPTION 'Expected existing table public.orders was not found.';
            END IF;
        END
        $$;
    `);
}

export const down = false;