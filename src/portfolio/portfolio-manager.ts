
import type { VirtualFill } from "../execution/order-types.js";
import type {
    PortfolioConfig,
    PortfolioState,
    PortfolioSnapshot
} from "./types.js";

const BALANCE_EPSILON = 1e-10;

export class PortfolioManager {
    private state: PortfolioState;
    private readonly feeRate: number;
    private readonly processedFillIds = new Set<string>();

    constructor(config: PortfolioConfig) {
        this.validateConfig(config);

        this.feeRate = config.feeRate;

        this.state = {
            cashBalance: config.initialCashBalance,
            assetBalance: config.initialAssetBalance,
            averageEntryPrice: config.initialAverageEntryPrice,
            realizedPnL: 0,
            totalFees: 0,
            updatedAt: Date.now()
        };
    }

    processFill(fill: VirtualFill): PortfolioState {
        this.validateFill(fill);

        if (this.processedFillIds.has(fill.id)) {
            throw new Error(`Fill ${fill.id} has already been processed.`);
        }

        const grossValue = fill.price * fill.quantity;

        if (!Number.isFinite(grossValue)) {
            throw new Error("Fill value exceeds the supported numeric range.");
        }

        const fee = grossValue * this.feeRate;

        if (!Number.isFinite(fee)) {
            throw new Error("Calculated fee exceeds the supported numeric range.");
        }

        if (fill.side === "BUY") {
            this.processBuy(fill, grossValue, fee);
        } else {
            this.processSell(fill, grossValue, fee);
        }

        this.state.totalFees += fee;
        this.state.updatedAt = Date.now();

        this.processedFillIds.add(fill.id);

        return this.getState();
    }


processFills(fills: VirtualFill[]): PortfolioState {
    const previousState = { ...this.state };
    const previousProcessedFillIds = new Set(this.processedFillIds);

    try {
        for (const fill of fills) {
            this.processFill(fill);
        }

        return this.getState();
    } catch (error) {
        // Roll back all portfolio changes from this batch.
        this.state = previousState;

        this.processedFillIds.clear();

        for (const fillId of previousProcessedFillIds) {
            this.processedFillIds.add(fillId);
        }

        throw error;
    }
}


    getState(): PortfolioState {
        return { ...this.state };
    }

    getSnapshot(marketPrice: number): PortfolioSnapshot {
        if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
            throw new Error("Market price must be a positive finite number.");
        }

        const marketValue = this.state.assetBalance * marketPrice;

        const unrealizedPnL =
            marketValue -
            this.state.assetBalance * this.state.averageEntryPrice;

        const totalEquity = this.state.cashBalance + marketValue;

        return {
            cashBalance: this.state.cashBalance,
            assetBalance: this.state.assetBalance,
            averageEntryPrice: this.state.averageEntryPrice,
            realizedPnL: this.state.realizedPnL,
            unrealizedPnL,
            totalFees: this.state.totalFees,
            marketPrice,
            marketValue,
            totalEquity
        };
    }

    private processBuy(
        fill: VirtualFill,
        grossValue: number,
        fee: number
    ): void {
        const totalCost = grossValue + fee;

        if (this.state.cashBalance + BALANCE_EPSILON < totalCost) {
            throw new Error("Insufficient cash balance to execute BUY fill.");
        }

        const newAssetBalance =
            this.state.assetBalance + fill.quantity;

        const existingCostBasis =
            this.state.assetBalance * this.state.averageEntryPrice;

        const newAverageEntryPrice =
            (existingCostBasis + totalCost) / newAssetBalance;

        this.state.cashBalance -= totalCost;
        this.state.assetBalance = newAssetBalance;
        this.state.averageEntryPrice = newAverageEntryPrice;
    }

    private processSell(
        fill: VirtualFill,
        grossValue: number,
        fee: number
    ): void {
        if (
            this.state.assetBalance + BALANCE_EPSILON <
            fill.quantity
        ) {
            throw new Error("Insufficient asset balance to execute SELL fill.");
        }

        const costBasis =
            this.state.averageEntryPrice * fill.quantity;

        const netProceeds = grossValue - fee;

        const realizedProfit = netProceeds - costBasis;

        const remainingBalance =
            this.state.assetBalance - fill.quantity;

        this.state.cashBalance += netProceeds;
        this.state.realizedPnL += realizedProfit;

        if (remainingBalance <= BALANCE_EPSILON) {
            this.state.assetBalance = 0;
            this.state.averageEntryPrice = 0;
        } else {
            this.state.assetBalance = remainingBalance;
        }
    }

    private validateConfig(config: PortfolioConfig): void {
        if (
            !Number.isFinite(config.initialCashBalance) ||
            config.initialCashBalance < 0
        ) {
            throw new Error("Initial cash balance must be non-negative and finite.");
        }

        if (
            !Number.isFinite(config.initialAssetBalance) ||
            config.initialAssetBalance < 0
        ) {
            throw new Error("Initial asset balance must be non-negative and finite.");
        }

        if (
            !Number.isFinite(config.initialAverageEntryPrice) ||
            config.initialAverageEntryPrice < 0
        ) {
            throw new Error("Initial average entry price must be non-negative and finite.");
        }

        if (
            !Number.isFinite(config.feeRate) ||
            config.feeRate < 0 ||
            config.feeRate > 1
        ) {
            throw new Error("Fee rate must be between 0 and 1.");
        }

        if (
            config.initialAssetBalance > 0 &&
            config.initialAverageEntryPrice <= 0
        ) {
            throw new Error(
                "Average entry price must be positive when an initial asset balance exists."
            );
        }

        if (
            config.initialAssetBalance === 0 &&
            config.initialAverageEntryPrice !== 0
        ) {
            throw new Error(
                "Average entry price must be zero when initial asset balance is zero."
            );
        }
    }

    private validateFill(fill: VirtualFill): void {
        if (
            typeof fill.id !== "string" ||
            fill.id.trim().length === 0
        ) {
            throw new Error("Fill ID must be a non-empty string.");
        }

        if (
            typeof fill.orderId !== "string" ||
            fill.orderId.trim().length === 0
        ) {
            throw new Error("Order ID must be a non-empty string.");
        }

        if (fill.side !== "BUY" && fill.side !== "SELL") {
            throw new Error("Fill side must be BUY or SELL.");
        }

        if (!Number.isFinite(fill.price) || fill.price <= 0) {
            throw new Error("Fill price must be a positive finite number.");
        }

        if (!Number.isFinite(fill.quantity) || fill.quantity <= 0) {
            throw new Error("Fill quantity must be a positive finite number.");
        }

        if (!Number.isFinite(fill.timestamp) || fill.timestamp < 0) {
            throw new Error("Fill timestamp must be non-negative and finite.");
        }
    }

    createCheckpoint(): {
    state: PortfolioState;
    processedFillIds: Set<string>;
    } {
        return {
            state: { ...this.state },
            processedFillIds: new Set(this.processedFillIds)
        };
    }

    restoreCheckpoint(checkpoint: {
    state: PortfolioState;
    processedFillIds: Set<string>;
    }): void {
        this.state = { ...checkpoint.state };

        this.processedFillIds.clear();

        for (const fillId of checkpoint.processedFillIds) {
        this.processedFillIds.add(fillId);
        }
    }
}
