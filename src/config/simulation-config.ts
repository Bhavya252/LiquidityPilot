
import type { PortfolioConfig } from "../portfolio/types.js";
import type { RiskConfig } from "../risk/types.js";

export const portfolioConfig: PortfolioConfig = {
    initialCashBalance: 10_000,
    initialAssetBalance: 0.05,
    initialAverageEntryPrice: 90_000,
    feeRate: 0.001
};

export const riskConfig: RiskConfig = {
    maxInventory: 0.08,
    maxOrderQuantity: 0.001,
    maxPortfolioExposure: 10_000,
    maxDailyLoss: 100
};
