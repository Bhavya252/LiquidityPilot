import WebSocket from "ws";
import { calculateSpread } from "./spread-calculator.js";

interface BookTicker {
  u: number;
  s: string;
  b: string;
  B: string;
  a: string;
  A: string;
}

const BINANCE_URL =
  "wss://stream.binance.com:9443/ws/btcusdt@bookTicker";

  export function connectToBinanceBookTicker() {
  const ws = new WebSocket(BINANCE_URL);

  ws.on("open",()=>{
    console.log("Connected to Binance Book Ticker!");
  })

 
  ws.on("message", (data) => {
  const bookTicker: BookTicker = JSON.parse(data.toString());

  const bidPrice = Number(bookTicker.b);
  const askPrice = Number(bookTicker.a);
    const { spread, midPrice } = calculateSpread({ askPrice, bidPrice });

  console.log({
    symbol: bookTicker.s,
    bidPrice,
    bidQuantity: bookTicker.B,
    askPrice,
    askQuantity: bookTicker.A,
    spread,
    midPrice
  });
});
  ws.on("error",(error)=>{
    console.error("WebSocket error:", error.message);
  });

  ws.on("close", () => {
    console.log("Binance Book Ticker connection closed.");
  });

  return ws;
}
