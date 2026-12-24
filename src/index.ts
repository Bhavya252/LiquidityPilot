
import { connectToBinance } from "./market-data/binance-trade-stream.js";
import { connectToBinanceBookTicker } from "./market-data/binance-book-ticker.js";

import { strategyConfig } from "./strategy/strategy-config.js";
import { MarketMakingStrategy } from "./strategy/market-making-strategy.js";

import { VirtualOrderManager } from "./execution/virtual-order-manager.js";
import { VirtualMatchingEngine } from "./execution/virtual-matching-engine.js";
import { VirtualExecutionEngine } from "./execution/virtual-execution-engine.js";
import { StrategyExecutionCoordinator } from "./execution/strategy-execution-coordinator.js";

import type { InventoryConfig } from "./strategy/types.js";

console.log("Starting LiquidityPilot...");

const inventoryConfig: InventoryConfig = {
    targetInventory: 0.05,
    maxInventoryDeviation: 0.03,
    maxInventorySkewBps: 10
};

const strategy = new MarketMakingStrategy(
    strategyConfig,
    inventoryConfig
);

const orderManager = new VirtualOrderManager();

const matchingEngine = new VirtualMatchingEngine();

const executionEngine = new VirtualExecutionEngine(
    orderManager,
    matchingEngine
);

const coordinator = new StrategyExecutionCoordinator(
    strategy,
    orderManager,
    executionEngine
);

let tradeStreamStarted = false;

let lastLoggedBid: number | null = null;
let lastLoggedAsk: number | null = null;

// Receive live market prices and update virtual quotes.
connectToBinanceBookTicker((midPrice) => {

    const updatedOrders = coordinator.updateQuotes(
        midPrice,
        inventoryConfig.targetInventory
    );

    const buyOrder = updatedOrders.buyOrder;
    const sellOrder = updatedOrders.sellOrder;

    if (
        buyOrder.price !== lastLoggedBid ||
        sellOrder.price !== lastLoggedAsk
    ) {
        console.log("Updated market-making quotes:", {
            midPrice,
            buyPrice: buyOrder.price,
            sellPrice: sellOrder.price
        });

        lastLoggedBid = buyOrder.price;
        lastLoggedAsk = sellOrder.price;
    }

    // Start the trade stream only once.
    if (!tradeStreamStarted) {
        tradeStreamStarted = true;

        connectToBinance((trade) => {
            const fills = coordinator.processTrade(trade);

            if (fills.length > 0) {
                console.log("New virtual fills:", fills);

                console.log(
                    "Updated orders:",
                    coordinator.getAllOrders()
                );
            }
        });
    }
});
