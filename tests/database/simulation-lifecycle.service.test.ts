
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SimulationLifecycleService } from "../../src/database/services/simulation-lifecycle.service.js";
import type { SimulationRepository } from "../../src/database/repositories/simulation.repository.js";
import type { SimulationLock } from "../../src/database/simulation-lock.js";

describe("SimulationLifecycleService", () => {
    const findRunningSimulations = vi.fn();
    const failSimulation = vi.fn();
    const runExclusively = vi.fn();

    let lifecycleService: SimulationLifecycleService;

    beforeEach(() => {
        vi.clearAllMocks();

        const mockRepository = {
            findRunningSimulations,
            failSimulation
        } as unknown as SimulationRepository;

        const mockLock = {
            runExclusively
        } as unknown as SimulationLock;

        // Execute the supplied operation, simulating successful lock acquisition.
        runExclusively.mockImplementation(
            async (operation: () => Promise<void>) => operation()
        );

        lifecycleService = new SimulationLifecycleService(
            mockRepository,
            mockLock
        );
    });

    // Existing tests

    it("should allow creation when no simulation is running", async () => {
        findRunningSimulations.mockResolvedValue([]);

        await expect(
            lifecycleService.assertCanCreateNewSimulation()
        ).resolves.toBeUndefined();

        expect(findRunningSimulations).toHaveBeenCalledOnce();
    });

    it("should reject creation when one simulation is running", async () => {
        findRunningSimulations.mockResolvedValue([
            { id: "simulation-1" }
        ]);

        await expect(
            lifecycleService.assertCanCreateNewSimulation()
        ).rejects.toThrow("simulation-1");
    });

    it("should reject creation when multiple simulations are running", async () => {
        findRunningSimulations.mockResolvedValue([
            { id: "simulation-1" },
            { id: "simulation-2" }
        ]);

        await expect(
            lifecycleService.assertCanCreateNewSimulation()
        ).rejects.toThrow("simulation-1, simulation-2");
    });

    // New tests for failAbandonedSimulation

    it("should reject an empty simulation ID", async () => {
        await expect(
            lifecycleService.failAbandonedSimulation("")
        ).rejects.toThrow("Simulation ID is required.");

        expect(runExclusively).not.toHaveBeenCalled();
        expect(failSimulation).not.toHaveBeenCalled();
    });

    it("should reject a whitespace-only simulation ID", async () => {
        await expect(
            lifecycleService.failAbandonedSimulation("   ")
        ).rejects.toThrow("Simulation ID is required.");

        expect(runExclusively).not.toHaveBeenCalled();
    });

    it("should fail a RUNNING simulation while holding the lock", async () => {
        failSimulation.mockResolvedValue({
            id: "simulation-1",
            status: "FAILED"
        });

        await expect(
            lifecycleService.failAbandonedSimulation("simulation-1")
        ).resolves.toBeUndefined();

        expect(runExclusively).toHaveBeenCalledOnce();
        expect(failSimulation).toHaveBeenCalledWith("simulation-1");
    });

    it("should reject when the simulation does not exist or is not RUNNING", async () => {
        failSimulation.mockResolvedValue(null);

        await expect(
            lifecycleService.failAbandonedSimulation("simulation-1")
        ).rejects.toThrow(
            "Cannot fail simulation simulation-1. It does not exist or is not RUNNING."
        );
    });

    it("should propagate an error when the simulation lock cannot be acquired", async () => {
        runExclusively.mockRejectedValue(
            new Error("Another LiquidityPilot process is already running.")
        );

        await expect(
            lifecycleService.failAbandonedSimulation("simulation-1")
        ).rejects.toThrow(
            "Another LiquidityPilot process is already running."
        );

        expect(failSimulation).not.toHaveBeenCalled();
    });
});
