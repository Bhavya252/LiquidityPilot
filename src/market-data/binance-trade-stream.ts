
import WebSocket from "ws";
import type { MarketTrade } from "../execution/order-types.js";

interface BinanceTradeEvent {
    e: string;
    E: number;
    s: string;
    t: number;
    p: string;
    q: string;
    T: number;
    m: boolean;
}

const BINANCE_URL =
    "wss://stream.binance.com:9443/ws/btcusdt@trade";

export function connectToBinance(
    onTrade: (trade: MarketTrade) => void
) {
    const ws = new WebSocket(BINANCE_URL);

    ws.on("open", () => {
        console.log("Connected to Binance!");
        console.log("Listening for BTC/USDT trades...");
    });

    ws.on("message", (data) => {
        try {
            const event: BinanceTradeEvent =
                JSON.parse(data.toString());

            const price = Number(event.p);
            const quantity = Number(event.q);

            if (
                !Number.isFinite(price) ||
                price <= 0 ||
                !Number.isFinite(quantity) ||
                quantity <= 0 ||
                !Number.isFinite(event.T) ||
                typeof event.m !== "boolean"
            ) {
                console.error("Invalid Binance trade event");
                return;
            }

            const trade: MarketTrade = {
                price,
                quantity,
                aggressorSide: event.m ? "SELL" : "BUY",
                timestamp: event.T
            };

            console.log("[BINANCE TRADE RECEIVED]", trade);



            onTrade(trade);

        } catch (error) {
            console.error("Error processing Binance trade:", error);
        }
    });

    ws.on("error", (error) => {
        console.error("Trade WebSocket error:", error.message);
    });

    ws.on("close", () => {
        console.log("Binance trade connection closed.");
    });

    return ws;
}
