import type { VirtualFill, VirtualOrder } from "../../execution/order-types.js";

import { withTransaction } from "../transaction.js";

import { OrderRepository } from "../repositories/order.repository.js";
import { FillRepository } from "../repositories/fill.repository.js";

import type { PoolClient } from "pg";

export class ExecutionPersistenceError extends Error {
  readonly cause: unknown;

  constructor(cause: unknown) {
    super("Execution persistence failed.");

    this.name = "ExecutionPersistenceError";
    this.cause = cause;
  }
}

export class ExecutionPersistenceService {
  constructor(
    private readonly orderRepository = new OrderRepository(),
    private readonly fillRepository = new FillRepository(),
  ) {}

  private async persistTransaction(
  callback: (client: PoolClient) => Promise<void>,
): Promise<void> {
  try {
    await withTransaction(callback);
  } catch (error) {
    throw new ExecutionPersistenceError(error);
  }
}

  async persistOrderChanges(
    simulationId: string,
    cancelledOrders: VirtualOrder[],
    newOrders: VirtualOrder[],
  ): Promise<void> {
    if (cancelledOrders.length === 0 && newOrders.length === 0) {
      return;
    }

    await this.persistTransaction (async (client) => {
      // Update previously persisted orders that were cancelled.
      for (const order of [...cancelledOrders].sort((a, b) =>
  a.id.localeCompare(b.id)
)) {
  await this.orderRepository.cancelOrder(
    order.id,
    simulationId,
    order.updatedAt,
    client,
  );
}

      // Insert newly created orders.
      for (const order of newOrders) {
        await this.orderRepository.createOrder(order, simulationId, client);
      }
    });
  }

  async persistExecution(
    simulationId: string,
    fills: VirtualFill[],
    updatedOrders: VirtualOrder[],
  ): Promise<void> {
    if (fills.length === 0 && updatedOrders.length === 0) {
      return;
    }

    await this.persistTransaction (async (client) => {
      // Persist updated order states.
      
      
      for (const order of [...updatedOrders].sort((a, b) =>
  a.id.localeCompare(b.id)
)) {
  await this.orderRepository.updateOrder(order, simulationId, client);
}

      // Persist newly generated fills.
      for (const fill of fills) {
        await this.fillRepository.createFill(fill, client);
      }
    });
  }
}
