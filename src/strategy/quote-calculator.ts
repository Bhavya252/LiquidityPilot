import type { Quote, StrategyConfig } from "./types.js";

export function calculateQuotes(
    midPrice: number,
    config: StrategyConfig
): Quote {

    if (!Number.isFinite(midPrice) || midPrice <= 0) {
        throw new Error("Mid price must be a positive finite number.");
    }

    if (
        !Number.isFinite(config.targetSpreadBps) ||
        config.targetSpreadBps <= 0
    ) {
        throw new Error("Target spread must be a positive number.");
    }

    if (
        !Number.isFinite(config.quoteQuantity) ||
        config.quoteQuantity <= 0
    ) {
        throw new Error("Quote quantity must be a positive number.");
    }

    if (!Number.isFinite(config.tickSize) || config.tickSize <= 0) {
        throw new Error("Tick size must be a positive number.");
    }

    const halfSpread =
        (midPrice * config.targetSpreadBps) / 20000;

    const rawBidPrice = midPrice - halfSpread;
    const rawAskPrice = midPrice + halfSpread;

    const bidPrice =
        Number(
            (
                Math.floor(rawBidPrice / config.tickSize + 1e-10) *
                config.tickSize
            ).toFixed(8)
        );

    const askPrice =
        Number(
            (
                Math.ceil(rawAskPrice / config.tickSize - 1e-10) *
                config.tickSize
            ).toFixed(8)
        );

    if (bidPrice <= 0 || askPrice <= bidPrice) {
        throw new Error("Unable to generate valid quotes.");
    }

    return {
        bidPrice,
        askPrice,
        bidQuantity: config.quoteQuantity,
        askQuantity: config.quoteQuantity
    };
}