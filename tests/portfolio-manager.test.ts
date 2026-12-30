
import { describe, expect, it } from "vitest";
import { PortfolioManager } from "../src/portfolio/portfolio-manager.js";
import type { PortfolioConfig } from "../src/portfolio/types.js";
import type { VirtualFill } from "../src/execution/order-types.js";

const defaultConfig: PortfolioConfig = {
    initialCashBalance: 10_000,
    initialAssetBalance: 0,
    initialAverageEntryPrice: 0,
    feeRate: 0.001
};

function createFill(
    overrides: Partial<VirtualFill> = {}
): VirtualFill {
    return {
        id: "fill-1",
        orderId: "order-1",
        side: "BUY",
        price: 47_000,
        quantity: 0.001,
        timestamp: 1_700_000_000_000,
        ...overrides
    };
}

describe("PortfolioManager", () => {
    describe("initialization", () => {
        it("should initialize the portfolio with the supplied balances", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            const state = portfolio.getState();

            expect(state.cashBalance).toBe(10_000);
            expect(state.assetBalance).toBe(0);
            expect(state.averageEntryPrice).toBe(0);
            expect(state.realizedPnL).toBe(0);
            expect(state.totalFees).toBe(0);
        });

        it("should reject a negative initial cash balance", () => {
            expect(
                () =>
                    new PortfolioManager({
                        ...defaultConfig,
                        initialCashBalance: -100
                    })
            ).toThrow();
        });

        it("should reject an initial asset balance without an entry price", () => {
            expect(
                () =>
                    new PortfolioManager({
                        ...defaultConfig,
                        initialAssetBalance: 1,
                        initialAverageEntryPrice: 0
                    })
            ).toThrow();
        });

        it("should reject a fee rate greater than 1", () => {
            expect(
                () =>
                    new PortfolioManager({
                        ...defaultConfig,
                        feeRate: 1.5
                    })
            ).toThrow();
        });
    });

    describe("BUY fills", () => {
        it("should update cash and asset balances after a BUY", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            const state = portfolio.processFill(createFill());

            expect(state.cashBalance).toBeCloseTo(9_952.953);
            expect(state.assetBalance).toBeCloseTo(0.001);
            expect(state.averageEntryPrice).toBeCloseTo(47_047);
            expect(state.totalFees).toBeCloseTo(0.047);
        });

        it("should calculate weighted average entry price across multiple BUY fills", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            portfolio.processFill(
                createFill({
                    id: "fill-1",
                    price: 47_000,
                    quantity: 0.001
                })
            );

            const state = portfolio.processFill(
                createFill({
                    id: "fill-2",
                    price: 48_000,
                    quantity: 0.001
                })
            );

            expect(state.assetBalance).toBeCloseTo(0.002);
            expect(state.averageEntryPrice).toBeCloseTo(47_547.5);
            expect(state.totalFees).toBeCloseTo(0.095);
        });

        it("should reject a BUY when there is insufficient cash", () => {
            const portfolio = new PortfolioManager({
                ...defaultConfig,
                initialCashBalance: 10
            });

            expect(() =>
                portfolio.processFill(
                    createFill({
                        price: 47_000,
                        quantity: 0.001
                    })
                )
            ).toThrow("Insufficient cash balance");

            expect(portfolio.getState().cashBalance).toBe(10);
            expect(portfolio.getState().assetBalance).toBe(0);
        });
    });

    describe("SELL fills", () => {
        it("should calculate realised P&L after a SELL", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            portfolio.processFill(
                createFill({
                    id: "buy-1",
                    side: "BUY",
                    price: 47_000,
                    quantity: 0.001
                })
            );

            const state = portfolio.processFill(
                createFill({
                    id: "sell-1",
                    side: "SELL",
                    price: 49_000,
                    quantity: 0.001
                })
            );

            expect(state.assetBalance).toBe(0);
            expect(state.averageEntryPrice).toBe(0);
            expect(state.realizedPnL).toBeCloseTo(1.903);
            expect(state.totalFees).toBeCloseTo(0.096);
        });

        it("should preserve average entry price after a partial SELL", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            portfolio.processFill(
                createFill({
                    id: "buy-1",
                    quantity: 0.002
                })
            );

            const state = portfolio.processFill(
                createFill({
                    id: "sell-1",
                    side: "SELL",
                    price: 49_000,
                    quantity: 0.001
                })
            );

            expect(state.assetBalance).toBeCloseTo(0.001);
            expect(state.averageEntryPrice).toBeCloseTo(47_047);
        });

        it("should reject a SELL when there is insufficient asset balance", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            expect(() =>
                portfolio.processFill(
                    createFill({
                        side: "SELL",
                        quantity: 0.001
                    })
                )
            ).toThrow("Insufficient asset balance");

            expect(portfolio.getState().assetBalance).toBe(0);
        });

        it("should calculate a loss when selling below average entry price", () => {
            const portfolio = new PortfolioManager({
                ...defaultConfig,
                feeRate: 0
            });

            portfolio.processFill(
                createFill({
                    id: "buy-1",
                    price: 47_000,
                    quantity: 0.001
                })
            );

            const state = portfolio.processFill(
                createFill({
                    id: "sell-1",
                    side: "SELL",
                    price: 46_000,
                    quantity: 0.001
                })
            );

            expect(state.realizedPnL).toBeCloseTo(-1);
        });
    });

    describe("fill validation and duplicate protection", () => {
        it("should reject a duplicate fill ID", () => {
            const portfolio = new PortfolioManager(defaultConfig);
            const fill = createFill();

            portfolio.processFill(fill);

            expect(() => portfolio.processFill(fill)).toThrow(
                "already been processed"
            );

            expect(portfolio.getState().assetBalance).toBeCloseTo(0.001);
        });

        it("should reject a fill with an invalid price", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            expect(() =>
                portfolio.processFill(
                    createFill({ price: -1 })
                )
            ).toThrow("Fill price");
        });

        it("should reject a fill with an invalid quantity", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            expect(() =>
                portfolio.processFill(
                    createFill({ quantity: 0 })
                )
            ).toThrow("Fill quantity");
        });

        it("should reject an invalid fill side", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            expect(() =>
                portfolio.processFill(
                    createFill({ side: "INVALID" as "BUY" })
                )
            ).toThrow("Fill side");
        });
    });

    describe("portfolio snapshot", () => {
        it("should calculate market value, unrealised P&L and total equity", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            portfolio.processFill(
                createFill({
                    price: 47_000,
                    quantity: 0.001
                })
            );

            const snapshot = portfolio.getSnapshot(50_000);

            expect(snapshot.marketValue).toBeCloseTo(50);
            expect(snapshot.unrealizedPnL).toBeCloseTo(2.953);
            expect(snapshot.totalEquity).toBeCloseTo(10_002.953);
            expect(snapshot.realizedPnL).toBe(0);
        });

        it("should reject an invalid market price", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            expect(() => portfolio.getSnapshot(0)).toThrow(
                "Market price"
            );
        });
    });


    describe("batch processing and checkpoints", () => {
        it("should rollback all portfolio changes when a batch fails", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            const validFill = createFill({
                id: "valid-fill",
                price: 47_000,
                quantity: 0.001,
            });

            const invalidFill = createFill({
                id: "invalid-fill",
                side: "SELL",
                price: 49_000,
                quantity: 0.002,
            });

            expect(() =>
                portfolio.processFills([validFill, invalidFill])
            ).toThrow("Insufficient asset balance");

            const state = portfolio.getState();

            expect(state.cashBalance).toBe(10_000);
            expect(state.assetBalance).toBe(0);
            expect(state.totalFees).toBe(0);

            // The valid fill should also be rolled back from duplicate tracking.
            expect(() => portfolio.processFill(validFill)).not.toThrow();
        });

        it("should restore portfolio state and processed fill IDs from a checkpoint", () => {
            const portfolio = new PortfolioManager(defaultConfig);

            const firstFill = createFill({
                id: "checkpoint-fill-1",
            });

            portfolio.processFill(firstFill);

            const checkpoint = portfolio.createCheckpoint();

            portfolio.processFill(
                createFill({
                    id: "checkpoint-fill-2",
                    price: 48_000,
                })
            );

            portfolio.restoreCheckpoint(checkpoint);

            const restoredState = portfolio.getState();

            expect(restoredState.assetBalance).toBeCloseTo(0.001);
            expect(restoredState.cashBalance).toBeCloseTo(9_952.953);
            expect(restoredState.totalFees).toBeCloseTo(0.047);

            expect(() =>
                portfolio.processFill(firstFill)
            ).toThrow("already been processed");
        });


it("should process multiple valid fills in a batch", () => {
    const portfolio = new PortfolioManager(defaultConfig);

    const fills = [
        createFill({
            id: "batch-fill-1",
            side: "BUY",
            price: 47_000,
            quantity: 0.001
        }),
        createFill({
            id: "batch-fill-2",
            side: "BUY",
            price: 48_000,
            quantity: 0.001
        })
    ];

    const state = portfolio.processFills(fills);

    expect(state.assetBalance).toBeCloseTo(0.002);
    expect(state.cashBalance).toBeCloseTo(9_904.905);
    expect(state.averageEntryPrice).toBeCloseTo(47_547.5);
    expect(state.totalFees).toBeCloseTo(0.095);
});

    });

});
