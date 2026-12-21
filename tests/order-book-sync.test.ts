
import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventEmitter } from "node:events";

import { OrderBookProcessor } from "../src/orderbook/order-book-processor.js";
import { OrderBookSync } from "../src/orderbook/order-book-sync.js";

// Mock REST snapshot
vi.mock("../src/market-data/binance-snapshot.js", () => ({
    fetchOrderBookSnapshot: vi.fn(),

    convertBinanceSnapshot: vi.fn((snapshot: {
        lastUpdateId: number;
        bids: string[][];
        asks: string[][];
    }) => ({
        lastUpdateId: snapshot.lastUpdateId,

        bids: snapshot.bids.map(([price, quantity]) => ({
            price: Number(price),
            quantity: Number(quantity),
        })),

        asks: snapshot.asks.map(([price, quantity]) => ({
            price: Number(price),
            quantity: Number(quantity),
        })),
    })),
}));

// Mock Depth WebSocket
const mockWebSocket = new EventEmitter();

vi.mock("../src/market-data/binance-depth-stream.js", () => ({
    connectToBinanceDepth: vi.fn(() => mockWebSocket),
}));

import { fetchOrderBookSnapshot } from "../src/market-data/binance-snapshot.js";

// Helper to emit a Binance depth event
function emitDepthEvent(event: {
    e: string;
    E: number;
    s: string;
    U: number;
    u: number;
    b: string[][];
    a: string[][];
}): void {
    mockWebSocket.emit(
        "message",
        Buffer.from(JSON.stringify(event))
    );
}

describe("OrderBookSync", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockWebSocket.removeAllListeners();
    });

    // TEST 1: Initial synchronization
    it("should initialize the order book and apply the bridging event", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot).mockResolvedValue({
            lastUpdateId: 101,
            bids: [["100", "2"]],
            asks: [["102", "3"]],
        });

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
        });

        const startPromise = sync.start();

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456789,
            s: "BTCUSDT",
            U: 101,
            u: 105,
            b: [["100", "5"]],
            a: [["102", "4"]],
        });

        await startPromise;

        expect(processor.getBestBid()).toBe(100);
        expect(processor.getBestAsk()).toBe(102);
        expect(processor.getSortedBids()[0]?.quantity).toBe(5);
        expect(processor.getSortedAsks()[0]?.quantity).toBe(4);
    });

    // TEST 2: Stale event handling
    it("should ignore stale depth events", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot).mockResolvedValue({
            lastUpdateId: 200,
            bids: [["100", "2"]],
            asks: [["102", "3"]],
        });

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
        });

        const startPromise = sync.start();

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456789,
            s: "BTCUSDT",
            U: 200,
            u: 205,
            b: [["100", "5"]],
            a: [["102", "4"]],
        });

        await startPromise;

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456790,
            s: "BTCUSDT",
            U: 201,
            u: 203,
            b: [["100", "8"]],
            a: [],
        });

        expect(processor.getBestBid()).toBe(100);
        expect(processor.getSortedBids()[0]?.quantity).toBe(5);
        expect(processor.getSortedAsks()[0]?.quantity).toBe(4);
    });

    // TEST 3: Gap detection and recovery
    it("should resynchronize when an update gap is detected", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot)
            .mockResolvedValueOnce({
                lastUpdateId: 200,
                bids: [["100", "2"]],
                asks: [["102", "3"]],
            })
            .mockResolvedValueOnce({
                lastUpdateId: 209,
                bids: [["100", "6"]],
                asks: [["102", "7"]],
            });

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
        });

        const startPromise = sync.start();

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456789,
            s: "BTCUSDT",
            U: 200,
            u: 205,
            b: [["100", "5"]],
            a: [["102", "4"]],
        });

        await startPromise;

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456790,
            s: "BTCUSDT",
            U: 208,
            u: 210,
            b: [["100", "8"]],
            a: [],
        });

        await vi.waitFor(() => {
            expect(processor.getSortedBids()[0]?.quantity).toBe(8);
        });

        expect(fetchOrderBookSnapshot).toHaveBeenCalledTimes(2);
        expect(processor.getBestBid()).toBe(100);
        expect(processor.getSortedBids()[0]?.quantity).toBe(8);
        expect(processor.getSortedAsks()[0]?.quantity).toBe(7);
    });

    // TEST 4: Snapshot too old
    it("should retry when the REST snapshot is too old", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot)
            .mockResolvedValueOnce({
                lastUpdateId: 200,
                bids: [["100", "2"]],
                asks: [["102", "3"]],
            })
            .mockResolvedValueOnce({
                lastUpdateId: 205,
                bids: [["100", "4"]],
                asks: [["102", "5"]],
            });

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
            maxSnapshotAttempts: 3,
        });

        const startPromise = sync.start();

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456789,
            s: "BTCUSDT",
            U: 205,
            u: 207,
            b: [["100", "7"]],
            a: [["102", "8"]],
        });

        await startPromise;

        expect(fetchOrderBookSnapshot).toHaveBeenCalledTimes(2);
        expect(processor.getSortedBids()[0]?.quantity).toBe(7);
        expect(processor.getSortedAsks()[0]?.quantity).toBe(8);
    });

    // TEST 5: REST failure followed by success
    it("should retry when the REST snapshot request fails", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot)
            .mockRejectedValueOnce(new Error("Network error"))
            .mockResolvedValueOnce({
                lastUpdateId: 300,
                bids: [["100", "2"]],
                asks: [["102", "3"]],
            });

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
            maxSnapshotAttempts: 3,
        });

        const startPromise = sync.start();

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456789,
            s: "BTCUSDT",
            U: 300,
            u: 305,
            b: [["100", "6"]],
            a: [["102", "7"]],
        });

        await startPromise;

        expect(fetchOrderBookSnapshot).toHaveBeenCalledTimes(2);
        expect(processor.getSortedBids()[0]?.quantity).toBe(6);
        expect(processor.getSortedAsks()[0]?.quantity).toBe(7);
    });

    // TEST 6: REST retry limit
    it("should stop retrying after the maximum number of failed snapshot attempts", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot).mockRejectedValue(
            new Error("Binance API unavailable")
        );

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
            maxSnapshotAttempts: 2,
        });

        const startPromise = sync.start();

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456789,
            s: "BTCUSDT",
            U: 400,
            u: 405,
            b: [["100", "6"]],
            a: [["102", "7"]],
        });

        await expect(startPromise).rejects.toThrow(
            "Binance API unavailable"
        );

        expect(fetchOrderBookSnapshot).toHaveBeenCalledTimes(2);
    });

    // TEST 7: REST failure during background recovery
    it("should retry a failed REST request during gap recovery", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot)
            .mockResolvedValueOnce({
                lastUpdateId: 200,
                bids: [["100", "2"]],
                asks: [["102", "3"]],
            })
            .mockRejectedValueOnce(new Error("Temporary API failure"))
            .mockResolvedValueOnce({
                lastUpdateId: 209,
                bids: [["100", "6"]],
                asks: [["102", "7"]],
            });

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
            maxSnapshotAttempts: 3,
        });

        const startPromise = sync.start();

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456789,
            s: "BTCUSDT",
            U: 200,
            u: 205,
            b: [["100", "5"]],
            a: [["102", "4"]],
        });

        await startPromise;

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456790,
            s: "BTCUSDT",
            U: 208,
            u: 210,
            b: [["100", "8"]],
            a: [],
        });

        await vi.waitFor(() => {
            expect(processor.getSortedBids()[0]?.quantity).toBe(8);
            expect(fetchOrderBookSnapshot).toHaveBeenCalledTimes(3);
        });

        expect(processor.getSortedAsks()[0]?.quantity).toBe(7);
    });

    // TEST 8: Malformed JSON
    it("should ignore malformed JSON without crashing and process the next valid message", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot).mockResolvedValue({
            lastUpdateId: 500,
            bids: [["100", "2"]],
            asks: [["102", "3"]],
        });

        const errorSpy = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
        });

        const startPromise = sync.start();

        // Invalid JSON
        mockWebSocket.emit(
            "message",
            Buffer.from('{"e":"depthUpdate", invalid}')
        );

        // A valid event arrives after the malformed message
        emitDepthEvent({
            e: "depthUpdate",
            E: 123456789,
            s: "BTCUSDT",
            U: 500,
            u: 505,
            b: [["100", "5"]],
            a: [["102", "4"]],
        });

        await startPromise;

        expect(processor.getSortedBids()[0]?.quantity).toBe(5);
        expect(processor.getSortedAsks()[0]?.quantity).toBe(4);
        expect(errorSpy).toHaveBeenCalled();

        errorSpy.mockRestore();
    });

    // TEST 9: Missing required fields
    it("should reject a depth event with missing required fields", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot).mockResolvedValue({
            lastUpdateId: 600,
            bids: [["100", "2"]],
            asks: [["102", "3"]],
        });

        const warnSpy = vi
            .spyOn(console, "warn")
            .mockImplementation(() => {});

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
        });

        const startPromise = sync.start();

        // U is missing
        mockWebSocket.emit(
            "message",
            Buffer.from(JSON.stringify({
                e: "depthUpdate",
                E: 123456789,
                s: "BTCUSDT",
                u: 605,
                b: [["100", "9"]],
                a: [],
            }))
        );

        // Now send a valid bridging event
        emitDepthEvent({
            e: "depthUpdate",
            E: 123456790,
            s: "BTCUSDT",
            U: 600,
            u: 605,
            b: [["100", "5"]],
            a: [["102", "4"]],
        });

        await startPromise;

        expect(processor.getSortedBids()[0]?.quantity).toBe(5);
        expect(warnSpy).toHaveBeenCalled();

        warnSpy.mockRestore();
    });

    // TEST 10: Invalid price and quantity
    it("should reject price levels containing invalid prices or quantities", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot).mockResolvedValue({
            lastUpdateId: 700,
            bids: [["100", "2"]],
            asks: [["102", "3"]],
        });

        const warnSpy = vi
            .spyOn(console, "warn")
            .mockImplementation(() => {});

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
        });

        const startPromise = sync.start();

        // Negative quantity makes this event invalid
        mockWebSocket.emit(
            "message",
            Buffer.from(JSON.stringify({
                e: "depthUpdate",
                E: 123456789,
                s: "BTCUSDT",
                U: 700,
                u: 705,
                b: [["100", "-5"]],
                a: [],
            }))
        );

        // Valid event
        emitDepthEvent({
            e: "depthUpdate",
            E: 123456790,
            s: "BTCUSDT",
            U: 700,
            u: 705,
            b: [["100", "6"]],
            a: [["102", "7"]],
        });

        await startPromise;

        expect(processor.getSortedBids()[0]?.quantity).toBe(6);
        expect(processor.getSortedAsks()[0]?.quantity).toBe(7);
        expect(warnSpy).toHaveBeenCalled();

        warnSpy.mockRestore();
    });

    // TEST 11: Invalid update sequence
    it("should reject an event when its first update ID is greater than its final update ID", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot).mockResolvedValue({
            lastUpdateId: 800,
            bids: [["100", "2"]],
            asks: [["102", "3"]],
        });

        const warnSpy = vi
            .spyOn(console, "warn")
            .mockImplementation(() => {});

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
        });

        const startPromise = sync.start();

        mockWebSocket.emit(
            "message",
            Buffer.from(JSON.stringify({
                e: "depthUpdate",
                E: 123456789,
                s: "BTCUSDT",
                U: 810,
                u: 805,
                b: [["100", "9"]],
                a: [],
            }))
        );

        // Send a valid event afterwards
        emitDepthEvent({
            e: "depthUpdate",
            E: 123456790,
            s: "BTCUSDT",
            U: 800,
            u: 805,
            b: [["100", "5"]],
            a: [["102", "4"]],
        });

        await startPromise;

        expect(processor.getSortedBids()[0]?.quantity).toBe(5);
        expect(warnSpy).toHaveBeenCalled();

        warnSpy.mockRestore();
    });

    // TEST 12: Zero quantity is valid
    it("should accept zero quantity because it removes a price level", async () => {
        const processor = new OrderBookProcessor();

        vi.mocked(fetchOrderBookSnapshot).mockResolvedValue({
            lastUpdateId: 900,
            bids: [["100", "2"]],
            asks: [["102", "3"]],
        });

        const sync = new OrderBookSync(processor, {
            retryDelayMs: 0,
        });

        const startPromise = sync.start();

        emitDepthEvent({
            e: "depthUpdate",
            E: 123456789,
            s: "BTCUSDT",
            U: 900,
            u: 905,
            b: [["100", "0"]],
            a: [["102", "4"]],
        });

        await startPromise;

        expect(
            processor.getSortedBids().some(
                (level) => level.price === 100
            )
        ).toBe(false);

        expect(processor.getSortedAsks()[0]?.quantity).toBe(4);
    });

});

