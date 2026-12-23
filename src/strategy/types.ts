export interface StrategyConfig {
    targetSpreadBps: number;
    quoteQuantity: number;
    tickSize: number;
}

export interface Quote {
    bidPrice: number;
    askPrice: number;
    bidQuantity: number;
    askQuantity: number;
}

export interface InventoryConfig {
    targetInventory: number;
    maxInventoryDeviation: number;
    maxInventorySkewBps: number;
}