import { SimulationRepository } from "../repositories/simulation.repository.js";
import { SimulationLock } from "../simulation-lock.js";

export class SimulationLifecycleService {
    constructor(
        private readonly simulationRepository =
            new SimulationRepository(),
        private readonly simulationLock =
            new SimulationLock()
    ) {}

    async assertCanCreateNewSimulation(): Promise<void> {
        const runningSimulations =
            await this.simulationRepository.findRunningSimulations();

        if (runningSimulations.length > 0) {
            const existingIds = runningSimulations
                .map(simulation => simulation.id)
                .join(", ");

            throw new Error(
                `Cannot create a new simulation. Existing RUNNING simulation(s) found: ${existingIds}. ` +
                "Recover an existing simulation using SIMULATION_ID or resolve its lifecycle first."
            );
        }
    }

    async failAbandonedSimulation(
        simulationId: string
    ): Promise<void> {
        if (!simulationId.trim()) {
            throw new Error("Simulation ID is required.");
        }

        await this.simulationLock.runExclusively(async () => {
            const simulation =
                await this.simulationRepository.failSimulation(
                    simulationId
                );

            if (!simulation) {
                throw new Error(
                    `Cannot fail simulation ${simulationId}. It does not exist or is not RUNNING.`
                );
            }
        });
    }

    async stopSimulation(
        simulationId: string
    ): Promise<void> {
        if (!simulationId.trim()) {
            throw new Error("Simulation ID is required.");
        }

        const simulation =
            await this.simulationRepository.stopSimulation(
                simulationId
            );

        if (!simulation) {
            throw new Error(
                `Cannot stop simulation ${simulationId}. It does not exist or is not RUNNING.`
            );
        }
    }

    async resumeSimulation(
        simulationId: string
    ): Promise<void> {
        if (!simulationId.trim()) {
            throw new Error("Simulation ID is required.");
        }

        const simulation =
            await this.simulationRepository.resumeSimulation(
                simulationId
            );

        if (!simulation) {
            throw new Error(
                `Cannot resume simulation ${simulationId}. It does not exist or is not STOPPED.`
            );
        }
    }
}