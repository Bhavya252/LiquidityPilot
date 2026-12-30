
export class InFlightTaskTracker {
    private readonly tasks = new Set<Promise<unknown>>();

    track<T>(task: () => Promise<T>): Promise<T> {
        const promise = task();

        this.tasks.add(promise);

        void promise.then(
            () => this.tasks.delete(promise),
            () => this.tasks.delete(promise)
        );

        return promise;
    }

    async waitForAll(): Promise<void> {
        let waitCycle = 0;

        while (this.tasks.size > 0) {
            waitCycle++;

            console.log(
                `[SHUTDOWN DEBUG] Waiting cycle ${waitCycle}; pending tasks: ${this.tasks.size}`
            );

            await Promise.allSettled([...this.tasks]);

            console.log(
                `[SHUTDOWN DEBUG] Wait cycle ${waitCycle} finished; remaining tasks: ${this.tasks.size}`
            );
        }
    }
}

