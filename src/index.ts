
import { connectToBinance } from "./market-data/binance-trade-stream.js";
import { connectToBinanceBookTicker } from "./market-data/binance-book-ticker.js";

import { strategyConfig } from "./strategy/strategy-config.js";
import { MarketMakingStrategy } from "./strategy/market-making-strategy.js";

import { VirtualOrderManager } from "./execution/virtual-order-manager.js";
import { VirtualMatchingEngine } from "./execution/virtual-matching-engine.js";
import { VirtualExecutionEngine } from "./execution/virtual-execution-engine.js";
import { StrategyExecutionCoordinator } from "./execution/strategy-execution-coordinator.js";

import { PortfolioManager } from "./portfolio/portfolio-manager.js";
import { RiskManager } from "./risk/risk-manager.js";

import { SimulationRepository } from "./database/repositories/simulation.repository.js";
import { ExecutionPersistenceService } from "./database/services/execution-persistence.service.js";

import {
    portfolioConfig,
    riskConfig
} from "./config/simulation-config.js";

import type { InventoryConfig } from "./strategy/types.js";

async function main(): Promise<void> {
    console.log("Starting LiquidityPilot...");

    // Create a new simulation record in PostgreSQL.
    const simulationRepository = new SimulationRepository();

    const simulation = await simulationRepository.createSimulation();

    console.log("Simulation created:", simulation.id);

    const inventoryConfig: InventoryConfig = {
        targetInventory: 0.05,
        maxInventoryDeviation: 0.03,
        maxInventorySkewBps: 10
    };

    const strategy = new MarketMakingStrategy(
        strategyConfig,
        inventoryConfig
    );

    const portfolioManager = new PortfolioManager(portfolioConfig);

    const initialEquity =
        portfolioConfig.initialCashBalance +
        portfolioConfig.initialAssetBalance *
        portfolioConfig.initialAverageEntryPrice;

    const riskManager = new RiskManager(
        riskConfig,
        initialEquity,
        portfolioConfig.feeRate
    );

    const orderManager = new VirtualOrderManager();

    const matchingEngine = new VirtualMatchingEngine();

    const executionEngine = new VirtualExecutionEngine(
        orderManager,
        matchingEngine
    );

    const persistenceService = new ExecutionPersistenceService();

    const coordinator = new StrategyExecutionCoordinator(
        strategy,
        orderManager,
        executionEngine,
        simulation.id,
        persistenceService,
        0.5,
        portfolioManager,
        riskManager
    );

    let tradeStreamStarted = false;

    let lastLoggedBid: number | null = null;
    let lastLoggedAsk: number | null = null;
    let latestMidPrice: number | null = null;

    // Receive live market prices and persist updated virtual quotes.
    connectToBinanceBookTicker(async (midPrice) => {
        try {
            latestMidPrice = midPrice;

            const updatedOrders = await coordinator.updateQuotes(
                midPrice,
                portfolioManager.getState().assetBalance
            );

            const { buyOrder, sellOrder } = updatedOrders;

            if (
                buyOrder?.price !== lastLoggedBid ||
                sellOrder?.price !== lastLoggedAsk
            ) {
                console.log("Updated market-making quotes:", {
                    midPrice,
                    buyPrice: buyOrder?.price ?? "REJECTED",
                    sellPrice: sellOrder?.price ?? "REJECTED"
                });

                lastLoggedBid = buyOrder?.price ?? null;
                lastLoggedAsk = sellOrder?.price ?? null;
            }

            // Start the trade stream only once.
            if (!tradeStreamStarted) {
                tradeStreamStarted = true;

                connectToBinance(async (trade) => {
                    try {
                        const fills = await coordinator.processTrade(trade);

                        if (fills.length > 0) {
                            console.log("New virtual fills:", fills);

                            console.log(
                                "Updated orders:",
                                coordinator.getAllOrders()
                            );

                            if (latestMidPrice !== null) {
                                console.log(
                                    "Updated portfolio:",
                                    portfolioManager.getSnapshot(latestMidPrice)
                                );
                            }

                            console.log(
                                "Risk status:",
                                riskManager.getState()
                            );
                        }
                    } catch (error) {
                        console.error("Trade processing failed:", error);
                    }
                });
            }
        } catch (error) {
            console.error("Quote update failed:", error);
        }
    });
}

main().catch((error: unknown) => {
    console.error("Failed to start LiquidityPilot:", error);
    process.exitCode = 1;
});
