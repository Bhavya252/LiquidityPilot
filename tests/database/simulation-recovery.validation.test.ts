
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SimulationRecoveryService } from "../../src/database/services/simulation-recovery.service.js";
import type { SimulationRepository } from "../../src/database/repositories/simulation.repository.js";
import type { OrderRepository } from "../../src/database/repositories/order.repository.js";
import type { FillRepository } from "../../src/database/repositories/fill.repository.js";
import type { RiskStateRepository } from "../../src/database/repositories/risk-state.repository.js";

vi.mock("../../src/database/transaction.js", () => ({
    withTransaction: vi.fn(async (callback) => {
        return callback({ query: vi.fn() });
    })
}));

describe("SimulationRecoveryService - recovery validation", () => {
    const findById = vi.fn();
    const findBySimulationId = vi.fn();
    const findByOrderIds = vi.fn();
    const findRiskStateBySimulationId = vi.fn();

    let recoveryService: SimulationRecoveryService;

    const simulationId = "simulation-1";
    const orderId = "order-1";

    const simulation = {
        id: simulationId,
        status: "RUNNING",
        started_at: new Date(),
        ended_at: null,
        initial_cash_balance: "10000",
        initial_asset_balance: "0.05",
        initial_average_entry_price: "90000",
        fee_rate: "0.001"
    };

    const validOrder = {
        id: orderId,
        side: "BUY",
        price: "90000",
        quantity: "0.05",
        filled_quantity: "0.02",
        status: "PARTIALLY_FILLED",
        created_at: new Date(),
        updated_at: new Date()
    };

    const validFill = {
        id: "fill-1",
        order_id: orderId,
        side: "BUY",
        price: "89990",
        quantity: "0.02",
        executed_at: new Date()
    };

    beforeEach(() => {
        vi.clearAllMocks();

        findById.mockResolvedValue(simulation);
        findBySimulationId.mockResolvedValue([validOrder]);
        findByOrderIds.mockResolvedValue([validFill]);
        findRiskStateBySimulationId.mockResolvedValue(null);

        const mockSimulationRepository = {
            findById
        } as unknown as SimulationRepository;

        const mockOrderRepository = {
            findBySimulationId
        } as unknown as OrderRepository;

        const mockFillRepository = {
            findByOrderIds
        } as unknown as FillRepository;

        const mockRiskStateRepository = {
            findBySimulationId: findRiskStateBySimulationId
        } as unknown as RiskStateRepository;

        recoveryService = new SimulationRecoveryService(
            mockSimulationRepository,
            mockOrderRepository,
            mockFillRepository,
            mockRiskStateRepository
        );
    });

    it("should reject an order with an invalid quantity", async () => {
        findBySimulationId.mockResolvedValue([
            {
                ...validOrder,
                quantity: "0"
            }
        ]);

        await expect(
            recoveryService.loadSimulation(simulationId)
        ).rejects.toThrow("contains invalid quantities");
    });

    it("should reject an order whose filled quantity exceeds its total quantity", async () => {
        findBySimulationId.mockResolvedValue([
            {
                ...validOrder,
                filled_quantity: "0.06"
            }
        ]);

        await expect(
            recoveryService.loadSimulation(simulationId)
        ).rejects.toThrow("contains invalid quantities");
    });

    it("should reject a fill with an invalid quantity", async () => {
        findByOrderIds.mockResolvedValue([
            {
                ...validFill,
                quantity: "0"
            }
        ]);

        await expect(
            recoveryService.loadSimulation(simulationId)
        ).rejects.toThrow("contains invalid values");
    });

    it("should reject a fill with an invalid price", async () => {
        findByOrderIds.mockResolvedValue([
            {
                ...validFill,
                price: "-10"
            }
        ]);

        await expect(
            recoveryService.loadSimulation(simulationId)
        ).rejects.toThrow("contains invalid values");
    });

    it("should reject a fill referencing an unknown order", async () => {
        findByOrderIds.mockResolvedValue([
            {
                ...validFill,
                order_id: "unknown-order"
            }
        ]);

        await expect(
            recoveryService.loadSimulation(simulationId)
        ).rejects.toThrow("references unknown order");
    });

    it("should accept valid persisted orders and fills", async () => {
        const recovery =
            await recoveryService.loadSimulation(simulationId);

        expect(recovery.orders).toHaveLength(1);
        expect(recovery.fills).toHaveLength(1);
        expect(recovery.orders[0].filledQuantity).toBe(0.02);
    });
});
