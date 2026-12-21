import type {OrderBookSnapshot } from "../orderbook/type.js";
export interface BinanceOrderBookSnapshot {
    lastUpdateId: number;
    bids: string[][];
    asks: string[][];
}


const BINANCE_DEPTH_URL =
    "https://api.binance.com/api/v3/depth";

export async function fetchOrderBookSnapshot(
    symbol: string = "BTCUSDT",
    limit: number = 1000
    ): Promise<BinanceOrderBookSnapshot> {

    const response = await fetch(
        `${BINANCE_DEPTH_URL}?symbol=${symbol}&limit=${limit}`
    );

    if (!response.ok) {
        throw new Error(
            `Failed to fetch Binance snapshot: ${response.status}`
        );
    }

    const snapshot: BinanceOrderBookSnapshot =
        await response.json();

    return snapshot;
}

export function convertBinanceSnapshot(snapshot: BinanceOrderBookSnapshot): OrderBookSnapshot {
    return {
        lastUpdateId: snapshot.lastUpdateId,
        bids : snapshot.bids.map(([price, quantity]) => ({
            price: Number(price),
            quantity: Number(quantity)
        })),
        asks: snapshot.asks.map(([price, quantity]) => ({
            price: Number(price),
            quantity: Number(quantity)
        }))
    };
        
}
