
import { connectToBinance } from "./market-data/binance-trade-stream.js";
import { connectToBinanceBookTicker } from "./market-data/binance-book-ticker.js";

import { OrderBookProcessor } from "./orderbook/order-book-processor.js";
import { OrderBookSync } from "./orderbook/order-book-sync.js";

console.log("Starting LiquidityPilot...");

// Existing market data connections
connectToBinance();
connectToBinanceBookTicker();

// Create the local order book
const orderBookProcessor = new OrderBookProcessor();

// Synchronize it with Binance
const orderBookSync = new OrderBookSync(orderBookProcessor);

await orderBookSync.start();
