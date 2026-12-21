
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
}

// Validate one bid/ask price level.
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

// Validate the complete incoming Binance depth event.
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

    if (event.e !== "depthUpdate") {
        return false;
    }

    if (event.s !== "BTCUSDT") {
        return false;
    }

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

    if (
        !Array.isArray(event.b) ||
        !Array.isArray(event.a)
    ) {
        return false;
    }

    if (!event.b.every(isValidPriceLevel)) {
        return false;
    }

    if (!event.a.every(isValidPriceLevel)) {
        return false;
    }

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

    constructor(
        processor: OrderBookProcessor,
        options: OrderBookSyncOptions = {}
    ) {
        this.processor = processor;

        this.maxSnapshotAttempts = options.maxSnapshotAttempts ?? 5;
        this.retryDelayMs = options.retryDelayMs ?? 1000;
    }

    async start(): Promise<void> {
        this.ws = connectToBinanceDepth();

        this.ws.on("message", (data) => {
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
                console.error("Unable to parse depth message:", error);
            }
        });

        console.log("Starting order book synchronization...");

        await this.synchronizeUntilReady();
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

            void this.synchronizeUntilReady().catch((error: unknown) => {
                console.error(
                    "Background resynchronization failed:",
                    error
                );
            });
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
        if (this.eventBuffer.length > 0) {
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
        if (this.resyncInProgress) {
            return;
        }

        this.resyncInProgress = true;

        try {
            while (!this.isSynchronized) {
                await this.waitForNextEvent();

                let attempts = 0;

                while (
                    !this.isSynchronized &&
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

                    console.log("Order book synchronized successfully!");
                    console.log("Latest update ID:", this.lastUpdateId);
                }

                if (
                    !this.isSynchronized &&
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
