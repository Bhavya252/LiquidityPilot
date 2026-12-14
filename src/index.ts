
import { connectToBinance } from "./market-data/binance-trade-stream.js";
import { connectToBinanceBookTicker } from "./market-data/binance-book-ticker.js";

console.log("Starting LiquidityPilot...");

connectToBinance();
connectToBinanceBookTicker();
