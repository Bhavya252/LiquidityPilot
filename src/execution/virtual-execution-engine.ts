import { VirtualOrderManager } from "./virtual-order-manager.js";
import { VirtualMatchingEngine } from "./virtual-matching-engine.js";

import type { MarketTrade, VirtualFill, VirtualOrder } from "./order-types.js";

const QUANTITY_PRECISION = 100_000_000;

function toUnits(quantity: number): number {
  return Math.round(quantity * QUANTITY_PRECISION);
}

function fromUnits(units: number): number {
  return units / QUANTITY_PRECISION;
}

export class VirtualExecutionEngine {
  private fills: VirtualFill[] = [];

  constructor(
    private readonly orderManager: VirtualOrderManager,
    private readonly matchingEngine: VirtualMatchingEngine,
  ) {}

  async processTrade(
    trade: MarketTrade,
    beforeCommit?: (
      fills: VirtualFill[],
      updatedOrders: VirtualOrder[],
    ) => Promise<void>,
  ): Promise<VirtualFill[]> {
    this.validateTrade(trade);

    const activeOrders = this.orderManager
      .getAllOrders()
      .filter(
        (order) =>
          order.status === "OPEN" || order.status === "PARTIALLY_FILLED",
      );

    const eligibleOrders = activeOrders.filter((order) => {
      return (
        (trade.aggressorSide === "SELL" && order.side === "BUY") ||
        (trade.aggressorSide === "BUY" && order.side === "SELL")
      );
    });

    console.log("[MATCHING DEBUG] Incoming trade:", {
      price: trade.price,
      quantity: trade.quantity,
      aggressorSide: trade.aggressorSide,
    });

    console.log("[MATCHING DEBUG] Active orders:", {
      total: activeOrders.length,
      eligible: eligibleOrders.length,
      orders: activeOrders.map((order) => ({
        id: order.id,
        side: order.side,
        price: order.price,
        remainingQuantity: order.remainingQuantity,
        status: order.status,
      })),
    });

    // Apply price-time priority.
    eligibleOrders.sort((a, b) => {
      if (a.price !== b.price) {
        return a.side === "BUY" ? b.price - a.price : a.price - b.price;
      }

      return a.createdAt - b.createdAt;
    });

    // Track remaining market trade quantity in integer units.
    let remainingTradeUnits = toUnits(trade.quantity);

    const newFills: VirtualFill[] = [];
    const updatedOrders: VirtualOrder[] = [];

    for (const order of eligibleOrders) {
      if (remainingTradeUnits <= 0) {
        break;
      }

      const availableTrade: MarketTrade = {
        ...trade,
        quantity: fromUnits(remainingTradeUnits),
      };

      // The order is a local copy, not yet committed.
      const fill = this.matchingEngine.matchTrade(order, availableTrade);

      console.log("[MATCHING DEBUG] Match attempt:", {
        orderId: order.id,
        orderSide: order.side,
        orderPrice: order.price,
        tradePrice: trade.price,
        aggressorSide: trade.aggressorSide,
        result: fill ? "FILL" : "NO MATCH",
        fillQuantity: fill?.quantity ?? 0
        });

      if (fill === null) {
        continue;
      }

      updatedOrders.push(order);
      newFills.push(fill);

      // Subtract the exact quantity recorded in the fill.
      remainingTradeUnits -= toUnits(fill.quantity);
    }

    // Allow portfolio processing and database persistence
    // before committing the proposed execution changes.
    if (beforeCommit) {
      await beforeCommit(newFills, updatedOrders);
    }

    // Commit matched orders after successful processing.
    for (const order of updatedOrders) {
      this.orderManager.updateOrder(order);
    }

    this.fills.push(...newFills);

    return newFills;
  }

  getAllFills(): VirtualFill[] {
    return this.fills.map((fill) => ({ ...fill }));
  }

  private validateTrade(trade: MarketTrade): void {
    if (
      !Number.isFinite(trade.price) ||
      trade.price <= 0 ||
      !Number.isFinite(trade.quantity) ||
      trade.quantity <= 0 ||
      !Number.isFinite(trade.timestamp) ||
      trade.timestamp < 0 ||
      (trade.aggressorSide !== "BUY" && trade.aggressorSide !== "SELL")
    ) {
      throw new Error("Invalid market trade.");
    }
  }

  restoreFills(fills: VirtualFill[]): void {
    this.fills = fills.map((fill) => ({ ...fill }));
  }
}
