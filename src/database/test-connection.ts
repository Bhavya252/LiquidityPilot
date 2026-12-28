import { pool } from "./connection.js";

async function testConnection(): Promise<void> {
    try {
        const result = await pool.query(`
            SELECT
                current_database(),
                current_user,
                version()
        `);

        console.log("Database connected successfully!");
        console.log(result.rows[0]);
    } catch (error) {
        console.error("Database connection failed:", error);
    } finally {
        await pool.end();
    }
}

testConnection();