
export type OrderSide = "BUY" | "SELL";

export type OrderStatus =
    | "OPEN"
    | "PARTIALLY_FILLED"
    | "FILLED"
    | "CANCELLED";

export interface CreateOrderRequest {
    side: OrderSide;
    price: number;
    quantity: number;
}

export interface VirtualOrder {
    id: string;
    side: OrderSide;
    price: number;
    quantity: number;
    filledQuantity: number;
    remainingQuantity: number;
    status: OrderStatus;
    createdAt: number;
    updatedAt: number;
}

export interface VirtualFill {
    id: string;
    orderId: string;
    side: OrderSide;
    price: number;
    quantity: number;
    timestamp: number;
}
export interface MarketTrade {
    price: number;
    quantity: number;
    aggressorSide: OrderSide;
    timestamp: number;
}