
import { describe, expect, it, vi } from "vitest";
import { InFlightTaskTracker } from "../../src/shared/in-flight-task-tracker.js";

describe("InFlightTaskTracker", () => {
    it("should execute and track a task", async () => {
        const tracker = new InFlightTaskTracker();
        const task = vi.fn().mockResolvedValue("completed");

        const result = await tracker.track(task);

        expect(result).toBe("completed");
        expect(task).toHaveBeenCalledOnce();

        await expect(tracker.waitForAll()).resolves.toBeUndefined();
    });

    it("should wait until an in-flight task completes", async () => {
        const tracker = new InFlightTaskTracker();

        let completeTask!: () => void;

        const taskPromise = new Promise<void>((resolve) => {
            completeTask = resolve;
        });

        tracker.track(() => taskPromise);

        let waitCompleted = false;

        const waitPromise = tracker.waitForAll().then(() => {
            waitCompleted = true;
        });

        // The task is still pending, so the wait must not finish.
        expect(waitCompleted).toBe(false);

        completeTask();

        await waitPromise;

        expect(waitCompleted).toBe(true);
    });

    it("should wait for multiple in-flight tasks", async () => {
        const tracker = new InFlightTaskTracker();

        let completeFirst!: () => void;
        let completeSecond!: () => void;

        const firstTask = new Promise<void>((resolve) => {
            completeFirst = resolve;
        });

        const secondTask = new Promise<void>((resolve) => {
            completeSecond = resolve;
        });

        tracker.track(() => firstTask);
        tracker.track(() => secondTask);

        let waitCompleted = false;

        const waitPromise = tracker.waitForAll().then(() => {
            waitCompleted = true;
        });

        completeFirst();

        // The second task is still pending.
        expect(waitCompleted).toBe(false);

        completeSecond();

        await waitPromise;

        expect(waitCompleted).toBe(true);
    });

    it("should stop tracking a task after it completes", async () => {
        const tracker = new InFlightTaskTracker();

        await tracker.track(async () => {
            return "done";
        });

        await expect(tracker.waitForAll()).resolves.toBeUndefined();
    });

    it("should stop tracking a task even when it rejects", async () => {
        const tracker = new InFlightTaskTracker();

        await expect(
            tracker.track(async () => {
                throw new Error("Task failed");
            })
        ).rejects.toThrow("Task failed");

        await expect(tracker.waitForAll()).resolves.toBeUndefined();
    });
});
