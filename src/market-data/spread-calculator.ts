interface SpreadData {
    askPrice: number;
    bidPrice: number;
}
interface SpreadResult {
    spread: number;
    midPrice: number;
}

export function calculateSpread(data: SpreadData): SpreadResult {
    if (
        !Number.isFinite(data.askPrice) ||
        !Number.isFinite(data.bidPrice) ||
        data.askPrice <= 0 ||
        data.bidPrice <= 0
    ) {
        throw new Error("Invalid bid or ask price");
    }

    if (data.askPrice < data.bidPrice) {
        throw new Error("Ask price cannot be lower than bid price");
    }

    const spread = Number((data.askPrice - data.bidPrice).toFixed(8));
    const midPrice = Number(((data.askPrice + data.bidPrice) / 2).toFixed(8));

    return { spread, midPrice };
}