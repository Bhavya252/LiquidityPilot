import WebSocket from "ws";

export interface BinanceDepthEvent {
    e: string;
    E: number;
    s: string;
    U: number;
    u: number;
    b: string[][];
    a: string[][];
}

const BINANCE_DEPTH_URL =
    "wss://stream.binance.com:9443/ws/btcusdt@depth@100ms";

export function connectToBinanceDepth() {
    const ws = new WebSocket(BINANCE_DEPTH_URL);

    ws.on("open", () => {
        console.log("Connected to Binance Depth Stream!");
    });

   
    ws.on("error", (error) => {
        console.error("Depth stream error:", error.message);
    });

    ws.on("close", () => {
        console.log("Binance Depth Stream connection closed.");
    });

    return ws;
}