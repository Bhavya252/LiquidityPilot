import type { Quote, InventoryConfig } from "./types.js";

export function adjustQuotesForInventory(
    baseQuote: Quote,
    currentInventory: number,
    midPrice: number,
    tickSize: number,
    config: InventoryConfig
): Quote {

    if (!Number.isFinite(currentInventory)) {
        throw new Error("Current inventory must be a finite number.");
    }

    if (!Number.isFinite(midPrice) || midPrice <= 0) {
        throw new Error("Mid price must be a positive finite number.");
    }

    if (!Number.isFinite(tickSize) || tickSize <= 0) {
        throw new Error("Tick size must be a positive number.");
    }

    if (
        !Number.isFinite(config.targetInventory) ||
        config.targetInventory < 0
    ) {
        throw new Error("Target inventory must be non-negative.");
    }

    if (
        !Number.isFinite(config.maxInventoryDeviation) ||
        config.maxInventoryDeviation <= 0
    ) {
        throw new Error("Maximum inventory deviation must be positive.");
    }

    if (
        !Number.isFinite(config.maxInventorySkewBps) ||
        config.maxInventorySkewBps < 0
    ) {
        throw new Error("Maximum inventory skew must be non-negative.");
    }

    const inventoryDeviation =
        currentInventory - config.targetInventory;

    const rawInventoryRatio =
        inventoryDeviation / config.maxInventoryDeviation;

    const inventoryRatio =
        Math.max(-1, Math.min(1, rawInventoryRatio));

    const skewBps =
        inventoryRatio * config.maxInventorySkewBps;

    const priceAdjustment =
        (midPrice * skewBps) / 10000;

    const rawBidPrice =
        baseQuote.bidPrice - priceAdjustment;

    const rawAskPrice =
        baseQuote.askPrice - priceAdjustment;

    const bidPrice = Number(
        (
            Math.floor(rawBidPrice / tickSize + 1e-10) *
            tickSize
        ).toFixed(8)
    );

    const askPrice = Number(
        (
            Math.ceil(rawAskPrice / tickSize - 1e-10) *
            tickSize
        ).toFixed(8)
    );

    if (bidPrice <= 0 || askPrice <= bidPrice) {
        throw new Error("Inventory adjustment produced invalid quotes.");
    }

    return {
        bidPrice,
        askPrice,
        bidQuantity: baseQuote.bidQuantity,
        askQuantity: baseQuote.askQuantity
    };
}