
import WebSocket from "ws";


const BINANCE_URL =
  "wss://stream.binance.com:9443/ws/btcusdt@trade";

export function connectToBinance() {
  const ws = new WebSocket(BINANCE_URL);

  ws.on("open", () => {
    console.log("Connected to Binance!");
    console.log("Listening for BTC/USDT trades...");
  });

  ws.on("message", (data) => {
    const trade = JSON.parse(data.toString());

    console.log({
      symbol: trade.s,
      price: trade.p,
      quantity: trade.q,
      timestamp: new Date(trade.T).toLocaleTimeString(),
    });
  });

  ws.on("error", (error) => {
    console.error("WebSocket error:", error.message);
  });

  ws.on("close", () => {
    console.log("Binance connection closed.");
  });

  return ws;
}
