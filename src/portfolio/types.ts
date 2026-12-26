
export interface PortfolioConfig {
    initialCashBalance: number;
    initialAssetBalance: number;
    initialAverageEntryPrice: number;
    feeRate: number;
}

export interface PortfolioState {
    cashBalance: number;
    assetBalance: number;
    averageEntryPrice: number;
    realizedPnL: number;
    totalFees: number;
    updatedAt: number;
}

export interface PortfolioSnapshot {
    cashBalance: number;
    assetBalance: number;
    averageEntryPrice: number;
    realizedPnL: number;
    unrealizedPnL: number;
    totalFees: number;
    marketPrice: number;
    marketValue: number;
    totalEquity: number;
}
