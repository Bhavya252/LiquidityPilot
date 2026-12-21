 export interface PriceLevel {
  price: number;
  quantity: number;
}

export interface OrderBook {
  bids: Map<number, number>;
  asks: Map<number, number>;
}

export interface OrderBookSnapshot{
    lastUpdateId: number;
    bids: PriceLevel[];
    asks: PriceLevel[];
}