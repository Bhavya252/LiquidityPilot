
import type { Quote, StrategyConfig, InventoryConfig } from "./types.js";

import { calculateQuotes } from "./quote-calculator.js";
import { adjustQuotesForInventory } from "./inventory-adjuster.js";

export class MarketMakingStrategy {
    constructor(
        private readonly strategyConfig: StrategyConfig,
        private readonly inventoryConfig: InventoryConfig
    ) {}

    generateQuote(
        midPrice: number,
        currentInventory: number
    ): Quote {
        // Step 1: Generate the initial symmetric quote.
        const baseQuote = calculateQuotes(
            midPrice,
            this.strategyConfig
        );

        // Step 2: Adjust the quote according to current inventory.
        const adjustedQuote = adjustQuotesForInventory(
            baseQuote,
            currentInventory,
            midPrice,
            this.strategyConfig.tickSize,
            this.inventoryConfig
        );

        // Step 3: Return the final quote.
        return adjustedQuote;
    }
}
