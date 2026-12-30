
export class InFlightTaskTracker {
    private readonly tasks = new Set<Promise<unknown>>();

    track<T>(task: () => Promise<T>): Promise<T> {
        const promise = task();

        this.tasks.add(promise);

        // Remove the task when it finishes, whether it succeeds or fails.
        void promise.then(
            () => this.tasks.delete(promise),
            () => this.tasks.delete(promise)
        );

        return promise;
    }

    async waitForAll(): Promise<void> {
        // Repeat in case a finishing task schedules another tracked task.
        while (this.tasks.size > 0) {
            await Promise.allSettled([...this.tasks]);
        }
    }
}
