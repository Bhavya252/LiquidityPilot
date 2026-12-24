
import WebSocket from "ws";
import { calculateSpread } from "./spread-calculator.js";

interface BookTicker {
    u: number;
    s: string;
    b: string;
    B: string;
    a: string;
    A: string;
}

const BINANCE_URL =
    "wss://stream.binance.com:9443/ws/btcusdt@bookTicker";

export function connectToBinanceBookTicker(
    onMidPrice: (midPrice: number) => void
) {
    const ws = new WebSocket(BINANCE_URL);

    ws.on("open", () => {
        console.log("Connected to Binance Book Ticker!");
    });

    ws.on("message", (data) => {
        try {
            const bookTicker: BookTicker =
                JSON.parse(data.toString());

            const bidPrice = Number(bookTicker.b);
            const askPrice = Number(bookTicker.a);

            if (
                !Number.isFinite(bidPrice) ||
                !Number.isFinite(askPrice) ||
                bidPrice <= 0 ||
                askPrice <= 0 ||
                askPrice < bidPrice
            ) {
                console.error("Invalid Binance book ticker data");
                return;
            }

            const { midPrice } = calculateSpread({
                askPrice,
                bidPrice
            });

            onMidPrice(midPrice);

        } catch (error) {
            console.error(
                "Error processing Binance book ticker:",
                error
            );
        }
    });

    ws.on("error", (error) => {
        console.error("BookTicker WebSocket error:", error.message);
    });

    ws.on("close", () => {
        console.log("Binance Book Ticker connection closed.");
    });

    return ws;
}
