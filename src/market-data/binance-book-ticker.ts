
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

interface BinanceBookTickerSnapshot {
    symbol: string;
    bidPrice: string;
    askPrice: string;
}

const BINANCE_URL =
    "wss://stream.binance.com:9443/ws/btcusdt@bookTicker";

const BINANCE_REST_URL =
    "https://api.binance.com/api/v3/ticker/bookTicker?symbol=BTCUSDT";

/**
 * Fetches a live Binance order-book snapshot and returns its midpoint.
 * Used to establish the initial portfolio valuation before a new
 * simulation is persisted.
 */
export async function fetchInitialBinanceMidPrice(): Promise<number> {
    const response = await fetch(BINANCE_REST_URL, {
        signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
        throw new Error(
            `Binance market snapshot request failed: ${response.status} ${response.statusText}`,
        );
    }

    const snapshot =
        (await response.json()) as BinanceBookTickerSnapshot;

    if (snapshot.symbol !== "BTCUSDT") {
        throw new Error(
            `Unexpected Binance symbol in market snapshot: ${snapshot.symbol}`,
        );
    }

    const bidPrice = Number(snapshot.bidPrice);
    const askPrice = Number(snapshot.askPrice);

    if (
        !Number.isFinite(bidPrice) ||
        !Number.isFinite(askPrice) ||
        bidPrice <= 0 ||
        askPrice <= 0 ||
        askPrice < bidPrice
    ) {
        throw new Error("Binance returned an invalid book ticker snapshot.");
    }

    const { midPrice } = calculateSpread({
        bidPrice,
        askPrice,
    });

    if (!Number.isFinite(midPrice) || midPrice <= 0) {
        throw new Error("Calculated Binance midpoint is invalid.");
    }

    return midPrice;
}

export function connectToBinanceBookTicker(
    onMidPrice: (midPrice: number) => void,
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
                bidPrice,
            });

            onMidPrice(midPrice);
        } catch (error) {
            console.error(
                "Error processing Binance book ticker:",
                error,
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
