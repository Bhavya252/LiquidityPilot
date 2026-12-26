
import { describe, expect, it } from "vitest";

import { RiskManager } from "../src/risk/risk-manager.js";

import type { RiskConfig } from "../src/risk/types.js";
import type { PortfolioSnapshot } from "../src/portfolio/types.js";

const defaultConfig: RiskConfig = {
    maxInventory: 0.1,
    maxOrderQuantity: 0.01,
    maxPortfolioExposure: 10_000,
    maxDailyLoss: 100
};

function createPortfolio(
    overrides: Partial<PortfolioSnapshot> = {}
): PortfolioSnapshot {
    return {
        cashBalance: 6_000,
        assetBalance: 0.05,
        averageEntryPrice: 80_000,
        realizedPnL: 0,
        unrealizedPnL: 0,
        totalFees: 0,
        marketPrice: 80_000,
        marketValue: 4_000,
        totalEquity: 10_000,
        ...overrides
    };
}

function createRiskManager(
    config: RiskConfig = defaultConfig
): RiskManager {
    return new RiskManager(config, 10_000);
}

describe("RiskManager", () => {
    describe("initialization", () => {
        it("should initialize risk state correctly", () => {
            const manager = createRiskManager();

            expect(manager.getState()).toEqual({
                tradingHalted: false,
                haltReason: null,
                dailyStartingEquity: 10_000,
                currentEquity: 10_000,
                dailyLoss: 0
            });
        });

        it("should reject invalid initial equity", () => {
            expect(
                () => new RiskManager(defaultConfig, 0)
            ).toThrow("Initial equity");

            expect(
                () => new RiskManager(defaultConfig, -100)
            ).toThrow("Initial equity");
        });

        it("should reject invalid risk configuration", () => {
            expect(
                () => createRiskManager({
                    ...defaultConfig,
                    maxInventory: 0
                })
            ).toThrow("Maximum inventory");

            expect(
                () => createRiskManager({
                    ...defaultConfig,
                    maxOrderQuantity: -1
                })
            ).toThrow("Maximum order quantity");

            expect(
                () => createRiskManager({
                    ...defaultConfig,
                    maxPortfolioExposure: 0
                })
            ).toThrow("Maximum portfolio exposure");

            expect(
                () => createRiskManager({
                    ...defaultConfig,
                    maxDailyLoss: -100
                })
            ).toThrow("Maximum daily loss");
        });
    });

    describe("order approval", () => {
        it("should approve a valid BUY order", () => {
            const manager = createRiskManager();

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: 80_000,
                    quantity: 0.01
                },
                createPortfolio()
            );

            expect(decision).toEqual({
                approved: true,
                reason: "Order approved."
            });
        });

        it("should approve a valid SELL order", () => {
            const manager = createRiskManager();

            const decision = manager.evaluateOrder(
                {
                    side: "SELL",
                    price: 80_000,
                    quantity: 0.01
                },
                createPortfolio()
            );

            expect(decision.approved).toBe(true);
        });

        it("should reject an order exceeding maximum quantity", () => {
            const manager = createRiskManager();

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: 80_000,
                    quantity: 0.02
                },
                createPortfolio()
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toContain("maximum allowed");
        });

        it("should reject a BUY that exceeds maximum inventory", () => {
            const manager = createRiskManager();

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: 80_000,
                    quantity: 0.01
                },
                createPortfolio({
                    assetBalance: 0.095
                })
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toContain("maximum inventory");
        });

        it("should reject a SELL that would create negative inventory", () => {
            const manager = createRiskManager();

            const decision = manager.evaluateOrder(
                {
                    side: "SELL",
                    price: 80_000,
                    quantity: 0.01
                },
                createPortfolio({
                    assetBalance: 0.005
                })
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toContain("negative inventory");
        });

        it("should reject an order exceeding maximum portfolio exposure", () => {
            const manager = createRiskManager({
                ...defaultConfig,
                maxInventory: 1,
                maxPortfolioExposure: 4_500
            });

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: 80_000,
                    quantity: 0.01
                },
                createPortfolio()
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toContain("portfolio exposure");
        });

        it("should allow a SELL that reduces portfolio exposure", () => {
            const manager = createRiskManager({
                ...defaultConfig,
                maxInventory: 1,
                maxPortfolioExposure: 4_500
            });

            const decision = manager.evaluateOrder(
                {
                    side: "SELL",
                    price: 80_000,
                    quantity: 0.01
                },
                createPortfolio()
            );

            expect(decision.approved).toBe(true);
        });
    });

    describe("reserved inventory protection", () => {
        it("should reject a BUY when outstanding BUY reservations exceed maximum inventory", () => {
            const manager = createRiskManager({
                ...defaultConfig,
                maxInventory: 0.1
            });

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: 80_000,
                    quantity: 0.01
                },
                createPortfolio({
                    assetBalance: 0.08
                }),
                {
                    buyQuantity: 0.015,
                    sellQuantity: 0
                }
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toBe(
                "Order would exceed the maximum inventory."
            );
        });

        it("should not use outstanding SELL orders to offset BUY reservations", () => {
            const manager = createRiskManager({
                ...defaultConfig,
                maxInventory: 0.1
            });

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: 80_000,
                    quantity: 0.01
                },
                createPortfolio({
                    assetBalance: 0.08
                }),
                {
                    buyQuantity: 0.015,
                    sellQuantity: 0.05
                }
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toBe(
                "Order would exceed the maximum inventory."
            );
        });

        it("should not use outstanding BUY orders to fund SELL reservations", () => {
            const manager = createRiskManager({
                ...defaultConfig,
                maxInventory: 0.1
            });

            const decision = manager.evaluateOrder(
                {
                    side: "SELL",
                    price: 80_000,
                    quantity: 0.01
                },
                createPortfolio({
                    assetBalance: 0.02
                }),
                {
                    buyQuantity: 0.05,
                    sellQuantity: 0.015
                }
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toBe(
                "Order would result in a negative inventory."
            );
        });
    });

    describe("order validation", () => {
        it("should reject an invalid order price", () => {
            const manager = createRiskManager();

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: -1,
                    quantity: 0.001
                },
                createPortfolio()
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toContain("price");
        });

        it("should reject an invalid order quantity", () => {
            const manager = createRiskManager();

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: 80_000,
                    quantity: 0
                },
                createPortfolio()
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toContain("quantity");
        });

        it("should reject an invalid portfolio snapshot", () => {
            const manager = createRiskManager();

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: 80_000,
                    quantity: 0.001
                },
                createPortfolio({
                    assetBalance: -1
                })
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toContain("Invalid portfolio");
        });
    });

    describe("daily loss protection", () => {
        it("should calculate daily loss when equity decreases", () => {
            const manager = createRiskManager();

            manager.updateEquity(9_950);

            expect(manager.getState().dailyLoss).toBe(50);
            expect(manager.getState().tradingHalted).toBe(false);
        });

        it("should halt trading when daily loss reaches the limit", () => {
            const manager = createRiskManager();

            manager.updateEquity(9_900);

            expect(manager.getState().dailyLoss).toBe(100);
            expect(manager.getState().tradingHalted).toBe(true);
        });

        it("should reject orders after daily loss shutdown", () => {
            const manager = createRiskManager();

            manager.updateEquity(9_800);

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: 80_000,
                    quantity: 0.001
                },
                createPortfolio({
                    totalEquity: 9_800
                })
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toContain("halted");
        });

        it("should not count an equity increase as daily loss", () => {
            const manager = createRiskManager();

            manager.updateEquity(10_200);

            expect(manager.getState().dailyLoss).toBe(0);
            expect(manager.getState().tradingHalted).toBe(false);
        });

        it("should reject invalid equity updates", () => {
            const manager = createRiskManager();

            expect(
                () => manager.updateEquity(-1)
            ).toThrow("Current equity");
        });
    });

    describe("emergency shutdown and resume", () => {
        it("should halt trading manually", () => {
            const manager = createRiskManager();

            manager.haltTrading("Emergency shutdown");

            expect(manager.getState().tradingHalted).toBe(true);
            expect(manager.getState().haltReason).toBe("Emergency shutdown");
        });

        it("should reject orders after emergency shutdown", () => {
            const manager = createRiskManager();

            manager.haltTrading("Emergency shutdown");

            const decision = manager.evaluateOrder(
                {
                    side: "BUY",
                    price: 80_000,
                    quantity: 0.001
                },
                createPortfolio()
            );

            expect(decision.approved).toBe(false);
            expect(decision.reason).toContain("Emergency shutdown");
        });

        it("should reject an empty shutdown reason", () => {
            const manager = createRiskManager();

            expect(
                () => manager.haltTrading(" ")
            ).toThrow("non-empty halt reason");
        });

        it("should resume trading after an emergency shutdown", () => {
            const manager = createRiskManager();

            manager.haltTrading("Emergency shutdown");
            manager.resumeTrading();

            expect(manager.getState().tradingHalted).toBe(false);
            expect(manager.getState().haltReason).toBe(null);
        });

        it("should not resume while the daily loss limit is breached", () => {
            const manager = createRiskManager();

            manager.updateEquity(9_800);

            expect(
                () => manager.resumeTrading()
            ).toThrow("daily loss limit");
        });

        it("should reset the daily baseline without automatically resuming trading", () => {
            const manager = createRiskManager();

            manager.haltTrading("Emergency shutdown");
            manager.resetDailyBaseline(9_500);

            const state = manager.getState();

            expect(state.dailyStartingEquity).toBe(9_500);
            expect(state.currentEquity).toBe(9_500);
            expect(state.dailyLoss).toBe(0);
            expect(state.tradingHalted).toBe(true);
        });

        it("should resume after resetting a breached daily baseline", () => {
            const manager = createRiskManager();

            manager.updateEquity(9_800);
            manager.resetDailyBaseline(9_800);
            manager.resumeTrading();

            expect(manager.getState().tradingHalted).toBe(false);
            expect(manager.getState().dailyLoss).toBe(0);
        });
    });
});
