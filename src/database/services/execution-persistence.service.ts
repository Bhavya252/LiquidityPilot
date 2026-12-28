
import type {
    VirtualFill,
    VirtualOrder
} from "../../execution/order-types.js";

import { withTransaction } from "../transaction.js";

import { OrderRepository } from "../repositories/order.repository.js";
import { FillRepository } from "../repositories/fill.repository.js";

export class ExecutionPersistenceService {
    constructor(
        private readonly orderRepository = new OrderRepository(),
        private readonly fillRepository = new FillRepository()
    ) {}

    async persistOrderChanges(
        simulationId: string,
        cancelledOrders: VirtualOrder[],
        newOrders: VirtualOrder[]
    ): Promise<void> {
        if (
            cancelledOrders.length === 0 &&
            newOrders.length === 0
        ) {
            return;
        }

        await withTransaction(async (client) => {
            // Update previously persisted orders that were cancelled.
            for (const order of cancelledOrders) {
                await this.orderRepository.updateOrder(
                    order,
                    client
                );
            }

            // Insert newly created orders.
            for (const order of newOrders) {
                await this.orderRepository.createOrder(
                    order,
                    simulationId,
                    client
                );
            }
        });
    }

    async persistExecution(
        simulationId: string,
        fills: VirtualFill[],
        updatedOrders: VirtualOrder[]
    ): Promise<void> {
        if (
            fills.length === 0 &&
            updatedOrders.length === 0
        ) {
            return;
        }

        await withTransaction(async (client) => {
            // Persist updated order states.
            for (const order of updatedOrders) {
                await this.orderRepository.updateOrder(
                    order,
                    client
                );
            }

            // Persist newly generated fills.
            for (const fill of fills) {
                await this.fillRepository.createFill(
                    fill,
                    client
                );
            }
        });
    }
}

