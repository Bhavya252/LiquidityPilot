
import { describe, it, expect, beforeEach } from "vitest";

import { MarketMakingStrategy } from "../src/strategy/market-making-strategy.js";
import { VirtualOrderManager } from "../src/execution/virtual-order-manager.js";
import { VirtualMatchingEngine } from "../src/execution/virtual-matching-engine.js";
import { VirtualExecutionEngine } from "../src/execution/virtual-execution-engine.js";
import { StrategyExecutionCoordinator } from "../src/execution/strategy-execution-coordinator.js";

import { PortfolioManager } from "../src/portfolio/portfolio-manager.js";
import { RiskManager } from "../src/risk/risk-manager.js";

import type { PortfolioConfig } from "../src/portfolio/types.js";
import type { RiskConfig } from "../src/risk/types.js";
import type { StrategyConfig, InventoryConfig } from "../src/strategy/types.js";

import type { ExecutionPersistenceService } from "../src/database/services/execution-persistence.service.js";

// Mock persistence so integration tests don't access PostgreSQL.
const mockPersistenceService = {
    persistExecution: async () => {},
    persistOrderChanges: async () => {}
} as unknown as ExecutionPersistenceService;

describe("Portfolio and Risk Integration", () => {
    let coordinator: StrategyExecutionCoordinator;
    let portfolioManager: PortfolioManager;
    let riskManager: RiskManager;
    let strategyConfig: StrategyConfig;

    const portfolioConfig: PortfolioConfig = {
        initialCashBalance: 10_000,
        initialAssetBalance: 0.05,
        initialAverageEntryPrice: 90_000,
        feeRate: 0.001
    };

    const inventoryConfig: InventoryConfig = {
        targetInventory: 0.05,
        maxInventoryDeviation: 0.03,
        maxInventorySkewBps: 10
    };

    function setup(maxInventory = 0.08) {
        strategyConfig = {
            targetSpreadBps: 20,
            quoteQuantity: 0.001,
            tickSize: 0.01
        };

        const strategy = new MarketMakingStrategy(
            strategyConfig,
            inventoryConfig
        );

        portfolioManager = new PortfolioManager(portfolioConfig);

        const riskConfig: RiskConfig = {
            maxInventory,
            maxOrderQuantity: 0.001,
            maxPortfolioExposure: 10_000,
            maxDailyLoss: 100
        };

        const initialEquity =
            portfolioConfig.initialCashBalance +
            portfolioConfig.initialAssetBalance *
            portfolioConfig.initialAverageEntryPrice;

        riskManager = new RiskManager(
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

        coordinator = new StrategyExecutionCoordinator(
            strategy,
            orderManager,
            executionEngine,
            "test-simulation-id",
            mockPersistenceService,
            0.5,
            portfolioManager,
            riskManager
        );
    }

    beforeEach(() => {
        setup();
    });

    it("should update portfolio balances after a BUY fill", async () => {
        const { buyOrder } = await coordinator.updateQuotes(
            100_000,
            0.05
        );

        expect(buyOrder).not.toBeNull();

        const fills = await coordinator.processTrade({
            price: 99_890,
            quantity: 0.001,
            aggressorSide: "SELL",
            timestamp: Date.now()
        });

        expect(fills).toHaveLength(1);

        const state = portfolioManager.getState();

        expect(state.assetBalance).toBeCloseTo(0.051, 8);
        expect(state.cashBalance).toBeCloseTo(9_900.0001, 6);
        expect(state.totalFees).toBeCloseTo(0.0999, 8);
    });

    it("should update portfolio balances after a SELL fill", async () => {
        const { sellOrder } = await coordinator.updateQuotes(
            100_000,
            0.05
        );

        expect(sellOrder).not.toBeNull();

        const fills = await coordinator.processTrade({
            price: 100_110,
            quantity: 0.001,
            aggressorSide: "BUY",
            timestamp: Date.now()
        });

        expect(fills).toHaveLength(1);

        const state = portfolioManager.getState();

        expect(state.assetBalance).toBeCloseTo(0.049, 8);
        expect(state.cashBalance).toBeCloseTo(10_099.9999, 6);
        expect(state.totalFees).toBeCloseTo(0.1001, 8);
    });

    it("should reject a BUY order that exceeds maximum inventory", async () => {
        setup(0.0505);

        const result = await coordinator.updateQuotes(
            100_000,
            0.05
        );

        expect(result.buyOrder).toBeNull();
        expect(result.sellOrder).not.toBeNull();

        const activeOrders = coordinator.getAllOrders().filter(
            order =>
                order.status === "OPEN" ||
                order.status === "PARTIALLY_FILLED"
        );

        expect(
            activeOrders.some(order => order.side === "BUY")
        ).toBe(false);

        expect(
            activeOrders.some(order => order.side === "SELL")
        ).toBe(true);
    });

    it("should retain an existing order when its replacement is rejected", async () => {
        setup(0.0515);

        const first = await coordinator.updateQuotes(
            100_000,
            0.05
        );

        expect(first.buyOrder).not.toBeNull();

        const originalBuyId = first.buyOrder!.id;

        // A replacement of 0.002 BTC would exceed the 0.0515 BTC limit.
        strategyConfig.quoteQuantity = 0.002;

        const second = await coordinator.updateQuotes(
            100_000,
            0.05
        );

        expect(second.buyOrder?.id).toBe(originalBuyId);

        const originalOrder = coordinator.getAllOrders().find(
            order => order.id === originalBuyId
        );

        expect(originalOrder?.status).toBe("OPEN");
    });

    it("should reject an order larger than the configured maximum order quantity", async () => {
        strategyConfig.quoteQuantity = 0.002;

        const result = await coordinator.updateQuotes(
            100_000,
            0.05
        );

        expect(result.buyOrder).toBeNull();
        expect(result.sellOrder).toBeNull();

        expect(
            coordinator.getAllOrders().filter(
                order =>
                    order.status === "OPEN" ||
                    order.status === "PARTIALLY_FILLED"
            )
        ).toHaveLength(0);
    });
});
