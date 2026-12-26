
import type { OrderSide } from "../execution/order-types.js";

export interface RiskConfig {
    maxInventory: number;
    maxOrderQuantity: number;
    maxPortfolioExposure: number;
    maxDailyLoss: number;
    
}

export interface RiskOrderRequest {
    side: OrderSide;
    price: number;
    quantity: number;
}

export interface RiskDecision {
    approved: boolean;
    reason: string;
}

export interface RiskState {
    tradingHalted: boolean;
    haltReason: string | null;
    dailyStartingEquity: number;
    currentEquity: number;
    dailyLoss: number;
}
