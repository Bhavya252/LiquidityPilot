
import { describe, it, expect } from "vitest";
import { OrderBookProcessor } from "../src/orderbook/order-book-processor.js";

describe("OrderBookProcessor", () => {
  // Best Bid
  it("should return the highest bid", () => {
    const processor = new OrderBookProcessor();

    processor.updateBid(100, 0.5);
    processor.updateBid(102, 1.2);
    processor.updateBid(101, 0.8);

    expect(processor.getBestBid()).toBe(102);
  });

  // Best Ask
  it("should return the lowest ask", () => {
    const processor = new OrderBookProcessor();

    processor.updateAsk(105, 0.4);
    processor.updateAsk(103, 0.7);
    processor.updateAsk(104, 1.1);

    expect(processor.getBestAsk()).toBe(103);
  });

  // Empty Order Book
  it("should return null when there are no bids", () => {
    const processor = new OrderBookProcessor();

    expect(processor.getBestBid()).toBeNull();
  });

  it("should return null when there are no asks", () => {
    const processor = new OrderBookProcessor();

    expect(processor.getBestAsk()).toBeNull();
  });

  // Updating Existing Price Levels
  it("should update quantity when the same bid price is received", () => {
    const processor = new OrderBookProcessor();

    processor.updateBid(100, 0.5);
    processor.updateBid(100, 1.5);

    expect(processor.getSortedBids()).toEqual([
      { price: 100, quantity: 1.5 },
    ]);
  });

  it("should update quantity when the same ask price is received", () => {
    const processor = new OrderBookProcessor();

    processor.updateAsk(105, 0.5);
    processor.updateAsk(105, 2);

    expect(processor.getSortedAsks()).toEqual([
      { price: 105, quantity: 2 },
    ]);
  });

  // Removing Price Levels
  it("should remove a bid", () => {
    const processor = new OrderBookProcessor();

    processor.updateBid(100, 0.5);
    processor.removeBid(100);

    expect(processor.getBestBid()).toBeNull();
  });

  it("should remove an ask", () => {
    const processor = new OrderBookProcessor();

    processor.updateAsk(105, 0.5);
    processor.removeAsk(105);

    expect(processor.getBestAsk()).toBeNull();
  });

  // Sorting
  it("should return bids in descending order", () => {
    const processor = new OrderBookProcessor();

    processor.updateBid(100, 0.5);
    processor.updateBid(102, 1.2);
    processor.updateBid(101, 0.8);

    expect(processor.getSortedBids()).toEqual([
      { price: 102, quantity: 1.2 },
      { price: 101, quantity: 0.8 },
      { price: 100, quantity: 0.5 },
    ]);
  });

  it("should return asks in ascending order", () => {
    const processor = new OrderBookProcessor();

    processor.updateAsk(105, 0.4);
    processor.updateAsk(103, 0.7);
    processor.updateAsk(104, 1.1);

    expect(processor.getSortedAsks()).toEqual([
      { price: 103, quantity: 0.7 },
      { price: 104, quantity: 1.1 },
      { price: 105, quantity: 0.4 },
    ]);
  });


it("should remove a bid when quantity is zero", () => {
  const processor = new OrderBookProcessor();

  processor.updateBid(100, 0.5);
  processor.updateBid(100, 0);

  expect(processor.getBestBid()).toBeNull();
});

it("should remove an ask when quantity is zero", () => {
  const processor = new OrderBookProcessor();

  processor.updateAsk(105, 0.5);
  processor.updateAsk(105, 0);

  expect(processor.getBestAsk()).toBeNull();
});


  it("should reject a negative bid price", () => {
    const processor = new OrderBookProcessor();

    expect(() => processor.updateBid(-100, 0.5)).toThrow();
  });

  it("should reject a zero bid price", () => {
    const processor = new OrderBookProcessor();

    expect(() => processor.updateBid(0, 0.5)).toThrow();
  });

  it("should reject a negative ask price", () => {
    const processor = new OrderBookProcessor();

    expect(() => processor.updateAsk(-100, 0.5)).toThrow();
  });

  it("should reject a negative quantity", () => {
    const processor = new OrderBookProcessor();

    expect(() => processor.updateBid(100, -0.5)).toThrow();
  });

  it("should reject NaN price", () => {
    const processor = new OrderBookProcessor();

    expect(() => processor.updateBid(NaN, 0.5)).toThrow();
  });

  it("should reject infinite quantity", () => {
    const processor = new OrderBookProcessor();

    expect(() => processor.updateAsk(100, Infinity)).toThrow();
  });
  it("should reject NaN ask price", () => {
    const processor = new OrderBookProcessor();

    expect(() => processor.updateAsk(NaN, 0.5)).toThrow();
});

it("should reject negative ask quantity", () => {
    const processor = new OrderBookProcessor();

    expect(() => processor.updateAsk(100, -0.5)).toThrow();
});

it("should preserve existing bids when an invalid update is received", () => {
    const processor = new OrderBookProcessor();

    processor.updateBid(100, 0.5);

    expect(() => processor.updateBid(-100, 1.5)).toThrow();

    expect(processor.getSortedBids()).toEqual([
        { price: 100, quantity: 0.5 },
    ]);
});

it("should preserve existing asks when an invalid update is received", () => {
    const processor = new OrderBookProcessor();

    processor.updateAsk(105, 0.8);

    expect(() => processor.updateAsk(105, -1)).toThrow();

    expect(processor.getSortedAsks()).toEqual([
        { price: 105, quantity: 0.8 },
    ]);
});

});

describe("Market Depth", () => {
    it("should calculate total bid depth", () => {
        const processor = new OrderBookProcessor();

        processor.updateBid(102, 1.2);
        processor.updateBid(101, 0.8);
        processor.updateBid(100, 0.5);

        expect(processor.getTotalBidDepth()).toBe(2.5);
    });

    it("should calculate total ask depth", () => {
        const processor = new OrderBookProcessor();

        processor.updateAsk(103, 0.6);
        processor.updateAsk(104, 1.4);
        processor.updateAsk(105, 0.5);

        expect(processor.getTotalAskDepth()).toBe(2.5);
    });

    it("should return zero bid depth for an empty book", () => {
        const processor = new OrderBookProcessor();

        expect(processor.getTotalBidDepth()).toBe(0);
    });

    it("should return zero ask depth for an empty book", () => {
        const processor = new OrderBookProcessor();

        expect(processor.getTotalAskDepth()).toBe(0);
    });
});

describe("Order Book Imbalance", () => {
    it("should return positive imbalance when bid depth is higher", () => {
        const processor = new OrderBookProcessor();

        processor.updateBid(102, 8);
        processor.updateAsk(103, 2);

        expect(processor.getImbalance()).toBeCloseTo(0.6);
    });

    it("should return negative imbalance when ask depth is higher", () => {
        const processor = new OrderBookProcessor();

        processor.updateBid(102, 2);
        processor.updateAsk(103, 8);

        expect(processor.getImbalance()).toBeCloseTo(-0.6);
    });

    it("should return zero when bid and ask depth are equal", () => {
        const processor = new OrderBookProcessor();

        processor.updateBid(102, 5);
        processor.updateAsk(103, 5);

        expect(processor.getImbalance()).toBe(0);
    });

    it("should return 1 when only bid depth exists", () => {
        const processor = new OrderBookProcessor();

        processor.updateBid(102, 5);

        expect(processor.getImbalance()).toBe(1);
    });

    it("should return -1 when only ask depth exists", () => {
        const processor = new OrderBookProcessor();

        processor.updateAsk(103, 5);

        expect(processor.getImbalance()).toBe(-1);
    });

    it("should return null when both sides are empty", () => {
        const processor = new OrderBookProcessor();

        expect(processor.getImbalance()).toBeNull();
    });
});

describe("Depth Within Price Range", () => {
    it("should calculate bid depth within the specified range", () => {
        const processor = new OrderBookProcessor();

        processor.updateBid(100000, 1.2);
        processor.updateBid(99800, 0.8);
        processor.updateBid(99500, 1.5);
        processor.updateBid(99000, 2.0);

        expect(processor.getBidDepthWithinRange(500)).toBeCloseTo(3.5);
    });

    it("should calculate ask depth within the specified range", () => {
        const processor = new OrderBookProcessor();

        processor.updateAsk(100100, 0.6);
        processor.updateAsk(100300, 1.4);
        processor.updateAsk(100500, 0.5);
        processor.updateAsk(100700, 2.0);

        expect(processor.getAskDepthWithinRange(500)).toBeCloseTo(2.5);
    });

    it("should return zero when the bid book is empty", () => {
        const processor = new OrderBookProcessor();

        expect(processor.getBidDepthWithinRange(500)).toBe(0);
    });

    it("should return zero when the ask book is empty", () => {
        const processor = new OrderBookProcessor();

        expect(processor.getAskDepthWithinRange(500)).toBe(0);
    });
});


describe("Cumulative Depth", () => {
    it("should calculate cumulative bid depth correctly", () => {
        const processor = new OrderBookProcessor();

        processor.updateBid(100, 2);
        processor.updateBid(99, 3);
        processor.updateBid(98, 1.5);

        expect(processor.getCumulativeBidDepth()).toEqual([
            { price: 100, quantity: 2 },
            { price: 99, quantity: 5 },
            { price: 98, quantity: 6.5 }
        ]);
    });

    it("should calculate cumulative ask depth correctly", () => {
        const processor = new OrderBookProcessor();

        processor.updateAsk(101, 1);
        processor.updateAsk(102, 2);
        processor.updateAsk(103, 3);

        expect(processor.getCumulativeAskDepth()).toEqual([
            { price: 101, quantity: 1 },
            { price: 102, quantity: 3 },
            { price: 103, quantity: 6 }
        ]);
    });

    it("should return an empty array when there are no bids", () => {
        const processor = new OrderBookProcessor();

        expect(processor.getCumulativeBidDepth()).toEqual([]);
    });

    it("should return an empty array when there are no asks", () => {
        const processor = new OrderBookProcessor();

        expect(processor.getCumulativeAskDepth()).toEqual([]);
    });

    it("should not modify original bids when calculating cumulative depth", () => {
        const processor = new OrderBookProcessor();

        processor.updateBid(100, 2);
        processor.updateBid(99, 3);

        processor.getCumulativeBidDepth();

        expect(processor.getSortedBids()).toEqual([
            { price: 100, quantity: 2 },
            { price: 99, quantity: 3 }
        ]);
    });

    it("should not modify original asks when calculating cumulative depth", () => {
        const processor = new OrderBookProcessor();

        processor.updateAsk(101, 1);
        processor.updateAsk(102, 2);

        processor.getCumulativeAskDepth();

        expect(processor.getSortedAsks()).toEqual([
            { price: 101, quantity: 1 },
            { price: 102, quantity: 2 }
        ]);
    });
});


describe("Snapshot Initialization", () => {
    it("should load bids and asks from a snapshot", () => {
        const processor = new OrderBookProcessor();

        processor.initializeFromSnapshot({
            lastUpdateId: 100,
            bids: [
                { price: 100, quantity: 2 },
                { price: 99, quantity: 3 },
            ],
            asks: [
                { price: 101, quantity: 1 },
                { price: 102, quantity: 4 },
            ],
        });

        expect(processor.getSortedBids()).toEqual([
            { price: 100, quantity: 2 },
            { price: 99, quantity: 3 },
        ]);

        expect(processor.getSortedAsks()).toEqual([
            { price: 101, quantity: 1 },
            { price: 102, quantity: 4 },
        ]);
    });

    it("should replace existing order book data with snapshot data", () => {
        const processor = new OrderBookProcessor();

        processor.updateBid(95, 5);
        processor.updateAsk(105, 3);

        processor.initializeFromSnapshot({
            lastUpdateId: 200,
            bids: [
                { price: 100, quantity: 2 },
            ],
            asks: [
                { price: 101, quantity: 1 },
            ],
        });

        expect(processor.getSortedBids()).toEqual([
            { price: 100, quantity: 2 },
        ]);

        expect(processor.getSortedAsks()).toEqual([
            { price: 101, quantity: 1 },
        ]);
    });

    it("should preserve existing order book when snapshot contains invalid data", () => {
        const processor = new OrderBookProcessor();

        processor.updateBid(95, 5);
        processor.updateAsk(105, 3);

        expect(() => {
            processor.initializeFromSnapshot({
                lastUpdateId: 300,
                bids: [
                    { price: 100, quantity: 2 },
                ],
                asks: [
                    { price: -101, quantity: 1 },
                ],
            });
        }).toThrow();

        expect(processor.getSortedBids()).toEqual([
            { price: 95, quantity: 5 },
        ]);

        expect(processor.getSortedAsks()).toEqual([
            { price: 105, quantity: 3 },
        ]);
    });
});

