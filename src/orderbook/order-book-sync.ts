
import { OrderBookProcessor } from "./order-book-processor.js";

import type {
    BinanceDepthEvent
} from "../market-data/binance-depth-stream.js";

import {
    fetchOrderBookSnapshot,
    convertBinanceSnapshot
} from "../market-data/binance-snapshot.js";

import type {
    OrderBookSnapshot
} from "./type.js";

import {
    connectToBinanceDepth
} from "../market-data/binance-depth-stream.js";

interface OrderBookSyncOptions {
    maxSnapshotAttempts?: number;
    retryDelayMs?: number;
    maxReconnectAttempts?: number;
    reconnectDelayMs?: number;
    maxReconnectDelayMs?: number;
}

function isValidPriceLevel(level: unknown): boolean {
    if (!Array.isArray(level) || level.length !== 2) {
        return false;
    }

    const [price, quantity] = level;

    if (
        typeof price !== "string" ||
        typeof quantity !== "string" ||
        price.trim() === "" ||
        quantity.trim() === ""
    ) {
        return false;
    }

    const numericPrice = Number(price);
    const numericQuantity = Number(quantity);

    return (
        Number.isFinite(numericPrice) &&
        numericPrice > 0 &&
        Number.isFinite(numericQuantity) &&
        numericQuantity >= 0
    );
}

function isValidDepthEvent(
    value: unknown
): value is BinanceDepthEvent {
    if (
        typeof value !== "object" ||
        value === null ||
        Array.isArray(value)
    ) {
        return false;
    }

    const event = value as Record<string, unknown>;

    if (event.e !== "depthUpdate") return false;
    if (event.s !== "BTCUSDT") return false;

    if (
        typeof event.E !== "number" ||
        !Number.isFinite(event.E)
    ) {
        return false;
    }

    if (
        typeof event.U !== "number" ||
        !Number.isSafeInteger(event.U) ||
        event.U <= 0
    ) {
        return false;
    }

    if (
        typeof event.u !== "number" ||
        !Number.isSafeInteger(event.u) ||
        event.u <= 0 ||
        event.U > event.u
    ) {
        return false;
    }

    if (!Array.isArray(event.b) || !Array.isArray(event.a)) {
        return false;
    }

    if (!event.b.every(isValidPriceLevel)) return false;
    if (!event.a.every(isValidPriceLevel)) return false;

    return true;
}

export class OrderBookSync {
    private processor: OrderBookProcessor;

    private eventBuffer: BinanceDepthEvent[] = [];

    private lastUpdateId: number | null = null;

    private ws: ReturnType<typeof connectToBinanceDepth> | null = null;

    private isSynchronized = false;

    private resyncInProgress = false;

    private eventWaiter: (() => void) | null = null;

    private readonly maxSnapshotAttempts: number;
    private readonly retryDelayMs: number;

    private readonly maxReconnectAttempts: number;
    private readonly reconnectDelayMs: number;
    private readonly maxReconnectDelayMs: number;

    private reconnectAttempts = 0;

    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    private stopped = false;

    constructor(
        processor: OrderBookProcessor,
        options: OrderBookSyncOptions = {}
    ) {
        this.processor = processor;

        this.maxSnapshotAttempts = options.maxSnapshotAttempts ?? 5;
        this.retryDelayMs = options.retryDelayMs ?? 1000;

        this.maxReconnectAttempts = options.maxReconnectAttempts ?? 10;
        this.reconnectDelayMs = options.reconnectDelayMs ?? 1000;
        this.maxReconnectDelayMs = options.maxReconnectDelayMs ?? 30000;
    }

    async start(): Promise<void> {
        if (this.stopped) {
            throw new Error("OrderBookSync has been stopped");
        }

        this.connectWebSocket();

        console.log("Starting order book synchronization...");

        await this.synchronizeUntilReady();
    }

    // Create a WebSocket connection and register its listeners.
    private connectWebSocket(): void {
        if (this.stopped || this.ws !== null) {
            return;
        }

        const socket = connectToBinanceDepth();

        this.ws = socket;

        socket.on("message", (data) => {
            // Ignore messages from an old connection.
            if (this.ws !== socket || this.stopped) {
                return;
            }

            try {
                const parsedMessage: unknown = JSON.parse(
                    data.toString()
                );

                if (!isValidDepthEvent(parsedMessage)) {
                    console.warn(
                        "Ignoring invalid Binance depth event:",
                        parsedMessage
                    );
                    return;
                }

                this.handleDepthEvent(parsedMessage);
            } catch (error) {
                console.error(
                    "Unable to parse depth message:",
                    error
                );
            }
        });

        socket.on("close", () => {
            if (this.ws !== socket) {
                return;
            }

            console.warn("Binance WebSocket disconnected.");

            this.handleDisconnect(socket);
        });

        socket.on("error", (error: Error) => {
            if (this.ws !== socket) {
                return;
            }

            console.error("Binance WebSocket error:", error.message);

            this.handleDisconnect(socket);

            // Ask the failed socket to close.
            socket.close();
        });

        console.log("WebSocket connection created.");
    }

    // Mark the book as unreliable and schedule reconnection.
    private handleDisconnect(
        socket: ReturnType<typeof connectToBinanceDepth>
    ): void {
        if (this.ws !== socket || this.stopped) {
            return;
        }

        this.ws = null;

        this.isSynchronized = false;

        // Events from the disconnected stream must not be reused.
        this.eventBuffer = [];

        // Wake an existing synchronization loop if it is waiting.
        this.notifyEventArrival();

        this.scheduleReconnect();
    }

    // Calculate an increasing reconnect delay.
    private getReconnectDelay(): number {
        const exponentialDelay =
            this.reconnectDelayMs *
            2 ** (this.reconnectAttempts - 1);

        return Math.min(
            exponentialDelay,
            this.maxReconnectDelayMs
        );
    }

    // Schedule only one reconnection attempt at a time.
    private scheduleReconnect(): void {
        if (
            this.stopped ||
            this.reconnectTimer !== null
        ) {
            return;
        }

        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.error(
                "Maximum WebSocket reconnection attempts reached."
            );
            return;
        }

        this.reconnectAttempts++;

        const delay = this.getReconnectDelay();

        console.log(
            `Reconnecting in ${delay}ms. Attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts}`
        );

        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;

            if (this.stopped) {
                return;
            }

            try {
                this.connectWebSocket();

                // Start synchronization using the new stream.
                void this.synchronizeUntilReady().catch(
                    (error: unknown) => {
                        console.error(
                            "Resynchronization after reconnect failed:",
                            error
                        );
                    }
                );
            } catch (error) {
                console.error(
                    "Unable to create WebSocket connection:",
                    error
                );

                this.scheduleReconnect();
            }
        }, delay);
    }

    // Explicitly stop the stream and cancel pending reconnections.
    stop(): void {
        this.stopped = true;

        if (this.reconnectTimer !== null) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }

        const socket = this.ws;

        this.ws = null;

        if (socket) {
            socket.removeAllListeners();
            socket.close();
        }

        this.isSynchronized = false;
        this.eventBuffer = [];

        this.notifyEventArrival();

        console.log("OrderBookSync stopped.");
    }

    private handleDepthEvent(event: BinanceDepthEvent): void {
        if (!this.isSynchronized) {
            this.eventBuffer.push(event);
            this.notifyEventArrival();
            return;
        }

        const result = this.processDepthEvent(event);

        if (result === "gap") {
            console.warn("Update gap detected. Resynchronizing...");

            this.isSynchronized = false;
            this.eventBuffer.push(event);

            void this.synchronizeUntilReady().catch(
                (error: unknown) => {
                    console.error(
                        "Background resynchronization failed:",
                        error
                    );
                }
            );
        }
    }

    private notifyEventArrival(): void {
        if (this.eventWaiter) {
            const resolve = this.eventWaiter;
            this.eventWaiter = null;
            resolve();
        }
    }

    private waitForNextEvent(): Promise<void> {
        if (
            this.eventBuffer.length > 0 ||
            this.stopped
        ) {
            return Promise.resolve();
        }

        return new Promise((resolve) => {
            this.eventWaiter = resolve;
        });
    }

    private delay(): Promise<void> {
        return new Promise((resolve) => {
            setTimeout(resolve, this.retryDelayMs);
        });
    }

    private async fetchSnapshot(): Promise<OrderBookSnapshot> {
        const rawSnapshot = await fetchOrderBookSnapshot();

        return convertBinanceSnapshot(rawSnapshot);
    }

    private initializeSnapshot(snapshot: OrderBookSnapshot): void {
        this.processor.initializeFromSnapshot(snapshot);
        this.lastUpdateId = snapshot.lastUpdateId;
    }

    private discardOutdatedEvents(snapshotLastUpdateId: number): void {
        this.eventBuffer = this.eventBuffer.filter(
            (event) => event.u > snapshotLastUpdateId
        );
    }

    private findFirstValidEvent(snapshotLastUpdateId: number): number {
        return this.eventBuffer.findIndex((event) => {
            return (
                event.U <= snapshotLastUpdateId + 1 &&
                snapshotLastUpdateId + 1 <= event.u
            );
        });
    }

    private applyDepthEvent(event: BinanceDepthEvent): void {
        for (const [price, quantity] of event.b) {
            this.processor.updateBid(
                Number(price),
                Number(quantity)
            );
        }

        for (const [price, quantity] of event.a) {
            this.processor.updateAsk(
                Number(price),
                Number(quantity)
            );
        }

        this.lastUpdateId = event.u;
    }

    private processDepthEvent(
        event: BinanceDepthEvent
    ): "applied" | "stale" | "gap" {
        if (this.lastUpdateId === null) {
            throw new Error("Order book is not initialized");
        }

        if (event.u <= this.lastUpdateId) {
            return "stale";
        }

        if (event.U > this.lastUpdateId + 1) {
            return "gap";
        }

        this.applyDepthEvent(event);

        return "applied";
    }

    private async synchronizeUntilReady(): Promise<void> {
        if (
            this.resyncInProgress ||
            this.stopped
        ) {
            return;
        }

        this.resyncInProgress = true;

        try {
            while (!this.isSynchronized && !this.stopped) {
                await this.waitForNextEvent();

                if (this.stopped) {
                    return;
                }

                let attempts = 0;

                while (
                    !this.isSynchronized &&
                    !this.stopped &&
                    attempts < this.maxSnapshotAttempts
                ) {
                    attempts++;

                    let snapshot: OrderBookSnapshot;

                    try {
                        snapshot = await this.fetchSnapshot();
                    } catch (error) {
                        console.error(
                            `Snapshot request failed (attempt ${attempts}/${this.maxSnapshotAttempts}):`,
                            error
                        );

                        if (attempts >= this.maxSnapshotAttempts) {
                            throw error;
                        }

                        await this.delay();
                        continue;
                    }

                    if (this.stopped) {
                        return;
                    }

                    if (this.eventBuffer.length === 0) {
                        break;
                    }

                    const firstEvent = this.eventBuffer[0];

                    if (!firstEvent) {
                        break;
                    }

                    if (snapshot.lastUpdateId < firstEvent.U) {
                        console.log("Snapshot too old. Retrying...");

                        if (attempts >= this.maxSnapshotAttempts) {
                            throw new Error(
                                "Unable to obtain a recent enough snapshot"
                            );
                        }

                        await this.delay();
                        continue;
                    }

                    this.discardOutdatedEvents(snapshot.lastUpdateId);

                    if (this.eventBuffer.length === 0) {
                        break;
                    }

                    const firstValidIndex =
                        this.findFirstValidEvent(snapshot.lastUpdateId);

                    if (firstValidIndex === -1) {
                        console.log(
                            "No bridging event found. Retrying..."
                        );

                        if (attempts >= this.maxSnapshotAttempts) {
                            throw new Error(
                                "Unable to find a bridging depth event"
                            );
                        }

                        await this.delay();
                        continue;
                    }

                    this.initializeSnapshot(snapshot);

                    this.eventBuffer.splice(0, firstValidIndex);

                    const eventsToApply = this.eventBuffer.splice(0);

                    let gapDetected = false;

                    for (let i = 0; i < eventsToApply.length; i++) {
                        const event = eventsToApply[i];

                        if (!event) {
                            continue;
                        }

                        const result = this.processDepthEvent(event);

                        if (result === "gap") {
                            this.eventBuffer.unshift(
                                ...eventsToApply.slice(i)
                            );

                            gapDetected = true;

                            console.warn("Gap found in buffered events.");

                            break;
                        }
                    }

                    if (gapDetected) {
                        break;
                    }

                    this.isSynchronized = true;
                    this.reconnectAttempts = 0;

                    console.log("Order book synchronized successfully!");
                    console.log("Latest update ID:", this.lastUpdateId);
                }

                if (
                    !this.isSynchronized &&
                    !this.stopped &&
                    attempts >= this.maxSnapshotAttempts
                ) {
                    throw new Error(
                        `Snapshot synchronization failed after ${this.maxSnapshotAttempts} attempts`
                    );
                }
            }
        } finally {
            this.resyncInProgress = false;
        }
    }
}
