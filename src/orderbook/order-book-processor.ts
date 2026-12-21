import type { PriceLevel ,OrderBookSnapshot } from "./type.js";

export class OrderBookProcessor {
    private bids: Map<number, number> = new Map();
    private asks: Map<number, number> = new Map();


    private validatePriceLevel(price: number, quantity: number): void {
    // Validation logic goes here
        if (!Number.isFinite(price) || price <= 0) {
            throw new Error("Invalid price level: Price must be a positive number.");
        }
        if (!Number.isFinite(quantity) || quantity < 0) {
            throw new Error("Invalid price level: Quantity must be a non-negative number.");
        }

    }

      updateBid(price: number, quantity: number): void {
        this.validatePriceLevel(price, quantity);
        if(quantity === 0){
            this.removeBid(price);
            return;
        }
        this.bids.set(price, quantity);
     }

     updateAsk(price: number, quantity: number): void {
        this.validatePriceLevel(price, quantity);
        if(quantity === 0){
            this.removeAsk(price);
            return;
        }
        this.asks.set(price,quantity);
    }

    removeBid(price: number): void {
        this.bids.delete(price);
    }

    removeAsk(price: number): void {
        this.asks.delete(price);
    }

    getBestBid(): number | null {
        if (this.bids.size === 0) {
        return null;
        }

        return Math.max(...this.bids.keys());
    }

    getBestAsk(): number | null {
        if (this.asks.size === 0) {
            return null;
        }

        return Math.min(...this.asks.keys());
    }

    getSortedBids(): PriceLevel[] {
        return [...this.bids.entries()]
            .map(([price, quantity]) => ({
            price,
             quantity,
        }))
        .sort((a, b) => b.price - a.price);
    }

    getSortedAsks(): PriceLevel[]{
        return [...this.asks.entries()]
            .map(([price, quantity]) => ({
            price,
            quantity,
        }))
        .sort((a, b) => a.price - b.price);
    }

    getTotalBidDepth(): number {
        return [...this.bids.values()].reduce((acc,q)=>acc + q, 0);
    }
    getTotalAskDepth(): number {
        return [...this.asks.values()].reduce((acc,q)=>acc + q, 0);
    }

    getImbalance(): number | null {
        const totalBidDepth = this.getTotalBidDepth();
        const totalAskDepth = this.getTotalAskDepth();

        if (totalBidDepth === 0 && totalAskDepth === 0) {
            return null;
        }

        return (totalBidDepth - totalAskDepth) / (totalBidDepth + totalAskDepth);
    }
    getBidDepthWithinRange(range: number): number {
        if(!Number.isFinite(range) || range <= 0){
            throw new Error("Invalid range: Range must be a positive number.");
        }

        const bestBid = this.getBestBid();
        if(bestBid === null){
            return 0;
        }

        let boundaryPrice = bestBid - range;

        return[...this.bids.entries()]
            .filter(([price, quantity]) => price >= boundaryPrice)
            .reduce((acc, [price, quantity]) => acc + quantity, 0);

    }
    getAskDepthWithinRange(range: number): number {
        if(!Number.isFinite(range) || range <= 0){
            throw new Error("Invalid range: Range must be a positive number.");
        }
        const bestAsk = this.getBestAsk();
        if(bestAsk === null){
            return 0;
        }

        const boundaryPrice = bestAsk + range;

        return [...this.asks.entries()]
            .filter(([price, quantity]) => price <= boundaryPrice)
            .reduce((acc, [price, quantity]) => acc + quantity, 0);

    }
    getCumulativeBidDepth(): PriceLevel[] {
    const sortedBids = this.getSortedBids();

    let cumulativeQuantity = 0;
    const result: PriceLevel[] = [];

    for (const level of sortedBids) {
        cumulativeQuantity += level.quantity;

        result.push({
            price: level.price,
            quantity: cumulativeQuantity
        });
    }

    return result;
}


    getCumulativeAskDepth(): PriceLevel[] {
    const sortedAsks = this.getSortedAsks();

    let cumulativeQuantity = 0;
    const result: PriceLevel[] = [];  
    
    for (const level of sortedAsks) {
        cumulativeQuantity += level.quantity;
        result.push({
            price: level.price,
            quantity: cumulativeQuantity
        });
    }

    return result;
    }

    
initializeFromSnapshot(snapshot: OrderBookSnapshot): void {
    const newBids = new Map<number, number>();
    const newAsks = new Map<number, number>();

    // Validate and prepare bids
    for (const level of snapshot.bids) {
        this.validatePriceLevel(level.price, level.quantity);

        if (level.quantity > 0) {
            newBids.set(level.price, level.quantity);
        }
    }

    // Validate and prepare asks
    for (const level of snapshot.asks) {
        this.validatePriceLevel(level.price, level.quantity);

        if (level.quantity > 0) {
            newAsks.set(level.price, level.quantity);
        }
    }

    // Replace existing order book only after validation succeeds
    this.bids = newBids;
    this.asks = newAsks;
}

}