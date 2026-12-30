
import { SimulationRepository } from "./src/database/repositories/simulation.repository.js";
import { pool } from "./src/database/connection.js";

async function main() {
  const simulationId =
    "c4d23c47-88a5-4a40-bdac-a64abc9d5dc8";

  try {
    const repository = new SimulationRepository();

    const result = await repository.stopSimulation(simulationId);

    if (!result) {
      throw new Error(
        "Simulation was not found or is not RUNNING."
      );
    }

    console.log("Old simulation stopped:", result.id);
    console.log("Status:", result.status);
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
