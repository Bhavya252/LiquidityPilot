
import type { PoolClient } from "pg";

import type {
    VirtualOrder,
    VirtualFill
} from "../../execution/order-types.js";

import type { PortfolioConfig } from "../../portfolio/types.js";
import type { RiskState } from "../../risk/types.js";

import { withTransaction } from "../transaction.js";

import { SimulationRepository } from "../repositories/simulation.repository.js";
import { OrderRepository } from "../repositories/order.repository.js";
import { FillRepository } from "../repositories/fill.repository.js";
import { RiskStateRepository } from "../repositories/risk-state.repository.js";

import { PortfolioManager } from "../../portfolio/portfolio-manager.js";

import { VirtualOrderManager } from "../../execution/virtual-order-manager.js";
import { VirtualExecutionEngine } from "../../execution/virtual-execution-engine.js";

export class SimulationRecoveryService {
    constructor(
        private readonly simulationRepository = new SimulationRepository(),
        private readonly orderRepository = new OrderRepository(),
        private readonly fillRepository = new FillRepository(),
        private readonly riskStateRepository = new RiskStateRepository()
    ) {}

    private validateRecoveryState(
    orders: VirtualOrder[],
    fills: VirtualFill[]
): void {
    const orderMap = new Map(
        orders.map(order => [order.id, order])
    );

    const filledQuantities = new Map<string, number>();

    for (const fill of fills) {
        const order = orderMap.get(fill.orderId);

        if (!order) {
            throw new Error(
                `Recovery failed: fill ${fill.id} references unknown order ${fill.orderId}.`
            );
        }

        if (
            !Number.isFinite(fill.quantity) ||
            fill.quantity <= 0 ||
            !Number.isFinite(fill.price) ||
            fill.price <= 0
        ) {
            throw new Error(
                `Recovery failed: fill ${fill.id} contains invalid values.`
            );
        }

        const currentQuantity =
            filledQuantities.get(fill.orderId) ?? 0;

        filledQuantities.set(
            fill.orderId,
            currentQuantity + fill.quantity
        );
    }

    for (const order of orders) {
        if (
            !Number.isFinite(order.quantity) ||
            order.quantity <= 0 ||
            !Number.isFinite(order.filledQuantity) ||
            order.filledQuantity < 0 ||
            order.filledQuantity > order.quantity
        ) {
            throw new Error(
                `Recovery failed: order ${order.id} contains invalid quantities.`
            );
        }

        const actualFilledQuantity =
            filledQuantities.get(order.id) ?? 0;

        const difference = Math.abs(
            actualFilledQuantity - order.filledQuantity
        );

        if (difference > 1e-8) {
            throw new Error(
                `Recovery failed: order ${order.id} has filled quantity ${order.filledQuantity}, but its persisted fills total ${actualFilledQuantity}.`
            );
        }
    }
    }

    async loadSimulation(simulationId: string) {
    return withTransaction(async (client: PoolClient) => {
        const simulation =
            await this.simulationRepository.findById(
                simulationId,
                client
            );

        if (!simulation) {
            throw new Error("Simulation not found.");
        }

        const orderRecords =
            await this.orderRepository.findBySimulationId(
                simulationId,
                client
            );

        const orderIds = orderRecords.map(order => order.id);

        const fillRecords =
            await this.fillRepository.findByOrderIds(
                orderIds,
                client
            );

        const riskStateRecord =
            await this.riskStateRepository.findBySimulationId(
                simulationId,
                client
            );

        const orders: VirtualOrder[] = orderRecords.map(order => {
            const quantity = Number(order.quantity);
            const filledQuantity = Number(order.filled_quantity);

            return {
                id: order.id,
                side: order.side,
                price: Number(order.price),
                quantity,
                filledQuantity,
                remainingQuantity: Number(
                    (quantity - filledQuantity).toFixed(8)
                ),
                status: order.status,
                createdAt: new Date(order.created_at).getTime(),
                updatedAt: new Date(order.updated_at).getTime()
            };
        });

        const fills: VirtualFill[] = fillRecords.map(fill => ({
            id: fill.id,
            orderId: fill.order_id,
            side: fill.side,
            price: Number(fill.price),
            quantity: Number(fill.quantity),
            timestamp: new Date(fill.executed_at).getTime()
        }));

        // Validate persisted orders and fills before recovery.
        this.validateRecoveryState(orders, fills);

        const portfolioConfig: PortfolioConfig = {
            initialCashBalance: Number(simulation.initial_cash_balance),
            initialAssetBalance: Number(simulation.initial_asset_balance),
            initialAverageEntryPrice: Number(
                simulation.initial_average_entry_price
            ),
            feeRate: Number(simulation.fee_rate)
        };

        const riskState: RiskState | null = riskStateRecord
            ? {
                tradingHalted: riskStateRecord.trading_halted,
                haltReason: riskStateRecord.halt_reason,
                dailyStartingEquity: Number(
                    riskStateRecord.daily_starting_equity
                ),
                currentEquity: Number(
                    riskStateRecord.current_equity
                ),
                dailyLoss: Number(riskStateRecord.daily_loss)
            }
            : null;

        return {
            simulation,
            portfolioConfig,
            orders,
            fills,
            riskState
        };
    });
    }
    restoreState(
        recovery: Awaited<ReturnType<SimulationRecoveryService["loadSimulation"]>>,
        orderManager: VirtualOrderManager,
        executionEngine: VirtualExecutionEngine
    ): PortfolioManager {
        // Restore previously persisted orders.
        orderManager.restoreCheckpoint(recovery.orders);

        // Restore historical execution records.
        executionEngine.restoreFills(recovery.fills);

        // Rebuild portfolio state from the original configuration.
        const portfolioManager = new PortfolioManager(
            recovery.portfolioConfig
        );

        portfolioManager.processFills(recovery.fills);

        return portfolioManager;
    }
}
