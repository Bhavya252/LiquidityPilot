import type { PortfolioSnapshot } from "../portfolio/types.js";
import type {
    RiskConfig,
    RiskOrderRequest,
    RiskDecision,
    RiskState
} from "./types.js";

const BALANCE_EPSILON = 1e-10;

export class RiskManager {
    private readonly config: RiskConfig;
    private readonly feeRate: number;
    private state: RiskState;

    constructor(
        config: RiskConfig,
        initialEquity: number,
        feeRate: number = 0.001
    ) {
        this.validateConfig(config);

        if (!Number.isFinite(initialEquity) || initialEquity <= 0) {
            throw new Error(
                "Initial equity must be a positive finite number."
            );
        }

        this.validateFeeRate(feeRate);

        this.config = { ...config };
        this.feeRate = feeRate;

        this.state = {
            tradingHalted: false,
            haltReason: null,
            dailyStartingEquity: initialEquity,
            currentEquity: initialEquity,
            dailyLoss: 0
        };
    }

    evaluateOrder(
        order: RiskOrderRequest,
        portfolio: PortfolioSnapshot,
        reservedInventory: {
            buyQuantity: number;
            sellQuantity: number;
        } = {
            buyQuantity: 0,
            sellQuantity: 0
        },
        reservedCash: number = 0
    ): RiskDecision {
        if (this.state.tradingHalted) {
            return this.reject(
                `Trading is halted: ${this.state.haltReason}`
            );
        }

        if (
            !Number.isFinite(portfolio.totalEquity) ||
            portfolio.totalEquity < 0
        ) {
            return this.reject("Invalid portfolio snapshot.");
        }

        this.updateEquity(portfolio.totalEquity);

        if (this.state.tradingHalted) {
            return this.reject(
                `Trading is halted: ${this.state.haltReason}`
            );
        }

        if (order.side !== "BUY" && order.side !== "SELL") {
            return this.reject("Invalid order side.");
        }

        if (
            !Number.isFinite(order.price) ||
            order.price <= 0
        ) {
            return this.reject(
                "Order price must be positive and finite."
            );
        }

        if (
            !Number.isFinite(order.quantity) ||
            order.quantity <= 0
        ) {
            return this.reject(
                "Order quantity must be positive and finite."
            );
        }

        if (
            !Number.isFinite(portfolio.cashBalance) ||
            portfolio.cashBalance < 0 ||
            !Number.isFinite(portfolio.assetBalance) ||
            portfolio.assetBalance < 0 ||
            !Number.isFinite(portfolio.marketPrice) ||
            portfolio.marketPrice <= 0 ||
            !Number.isFinite(portfolio.marketValue) ||
            portfolio.marketValue < 0
        ) {
            return this.reject("Invalid portfolio snapshot.");
        }

        if (
            !Number.isFinite(reservedInventory.buyQuantity) ||
            reservedInventory.buyQuantity < 0 ||
            !Number.isFinite(reservedInventory.sellQuantity) ||
            reservedInventory.sellQuantity < 0
        ) {
            return this.reject("Invalid reserved inventory.");
        }

        if (
            !Number.isFinite(reservedCash) ||
            reservedCash < 0
        ) {
            return this.reject("Invalid reserved cash.");
        }

        if (order.quantity > this.config.maxOrderQuantity) {
            return this.reject(
                "Order quantity exceeds the maximum allowed."
            );
        }

        // Calculate worst-case inventory independently.
        // BUY and SELL reservations must not offset each other.

        const maximumProjectedInventory =
            portfolio.assetBalance +
            reservedInventory.buyQuantity +
            (order.side === "BUY" ? order.quantity : 0);

        const minimumProjectedInventory =
            portfolio.assetBalance -
            reservedInventory.sellQuantity -
            (order.side === "SELL" ? order.quantity : 0);

        if (minimumProjectedInventory < -BALANCE_EPSILON) {
            return this.reject(
                "Order would result in a negative inventory."
            );
        }

        if (
            maximumProjectedInventory >
            this.config.maxInventory
        ) {
            return this.reject(
                "Order would exceed the maximum inventory."
            );
        }

        const projectedExposure =
            maximumProjectedInventory * portfolio.marketPrice;

        if (
            projectedExposure >
            this.config.maxPortfolioExposure
        ) {
            return this.reject(
                "Order would exceed the maximum portfolio exposure."
            );
        }

        // BUY orders reserve enough cash for the order and its fee.
        // Existing BUY reservations are included to prevent
        // multiple open orders from spending the same cash.

        if (order.side === "BUY") {
            const orderCost =
                order.price *
                order.quantity *
                (1 + this.feeRate);

            const totalRequiredCash = reservedCash + orderCost;

            if (
                !Number.isFinite(totalRequiredCash) ||
                totalRequiredCash >
                    portfolio.cashBalance + BALANCE_EPSILON
            ) {
                return this.reject(
                    "Insufficient cash for order and existing reservations."
                );
            }
        }

        return {
            approved: true,
            reason: "Order approved."
        };
    }

    updateEquity(currentEquity: number): void {
        if (!Number.isFinite(currentEquity) || currentEquity < 0) {
            throw new Error(
                "Current equity must be non-negative and finite."
            );
        }

        this.state.currentEquity = currentEquity;

        this.state.dailyLoss = Math.max(
            0,
            this.state.dailyStartingEquity - currentEquity
        );

        if (this.state.dailyLoss >= this.config.maxDailyLoss) {
            this.haltTrading("Maximum daily loss limit reached.");
        }
    }

    haltTrading(reason: string): void {
        if (
            typeof reason !== "string" ||
            reason.trim().length === 0
        ) {
            throw new Error("A non-empty halt reason is required.");
        }

        this.state.tradingHalted = true;
        this.state.haltReason = reason;
    }

    resumeTrading(): void {
        if (this.state.dailyLoss >= this.config.maxDailyLoss) {
            throw new Error(
                "Cannot resume trading while the daily loss limit is breached."
            );
        }

        this.state.tradingHalted = false;
        this.state.haltReason = null;
    }

    resetDailyBaseline(newStartingEquity: number): void {
        if (
            !Number.isFinite(newStartingEquity) ||
            newStartingEquity <= 0
        ) {
            throw new Error(
                "New starting equity must be positive and finite."
            );
        }

        this.state.dailyStartingEquity = newStartingEquity;
        this.state.currentEquity = newStartingEquity;
        this.state.dailyLoss = 0;
    }

    getState(): RiskState {
        return { ...this.state };
    }

    getFeeRate(): number {
        return this.feeRate;
    }

    private reject(reason: string): RiskDecision {
        return {
            approved: false,
            reason
        };
    }

    private validateFeeRate(feeRate: number): void {
        if (
            !Number.isFinite(feeRate) ||
            feeRate < 0 ||
            feeRate >= 1
        ) {
            throw new Error(
                "Fee rate must be finite and between 0 (inclusive) and 1 (exclusive)."
            );
        }
    }

    private validateConfig(config: RiskConfig): void {
        if (
            !Number.isFinite(config.maxInventory) ||
            config.maxInventory <= 0
        ) {
            throw new Error(
                "Maximum inventory must be positive and finite."
            );
        }

        if (
            !Number.isFinite(config.maxOrderQuantity) ||
            config.maxOrderQuantity <= 0
        ) {
            throw new Error(
                "Maximum order quantity must be positive and finite."
            );
        }

        if (
            !Number.isFinite(config.maxPortfolioExposure) ||
            config.maxPortfolioExposure <= 0
        ) {
            throw new Error(
                "Maximum portfolio exposure must be positive and finite."
            );
        }

        if (
            !Number.isFinite(config.maxDailyLoss) ||
            config.maxDailyLoss <= 0
        ) {
            throw new Error(
                "Maximum daily loss must be positive and finite."
            );
        }
    }

    createCheckpoint(): RiskState {
        return { ...this.state };
    }

    restoreCheckpoint(checkpoint: RiskState): void {
    if (
        !Number.isFinite(checkpoint.dailyStartingEquity) ||
        checkpoint.dailyStartingEquity <= 0 ||
        !Number.isFinite(checkpoint.currentEquity) ||
        checkpoint.currentEquity < 0 ||
        !Number.isFinite(checkpoint.dailyLoss) ||
        checkpoint.dailyLoss < 0
    ) {
        throw new Error("Invalid risk checkpoint.");
    }

    if (
        typeof checkpoint.tradingHalted !== "boolean" ||
        (
            checkpoint.haltReason !== null &&
            typeof checkpoint.haltReason !== "string"
        )
    ) {
        throw new Error("Invalid risk checkpoint.");
    }

        this.state = { ...checkpoint };
    }
}