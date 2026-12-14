# LiquidityPilot

### Real-Time Market-Making & Liquidity Management Simulator

LiquidityPilot is a Node.js and TypeScript-based market-making simulation system built to explore automated trading strategies, real-time market data processing, virtual order execution, inventory management, and risk controls.

The goal is to simulate how a market-making engine operates in a live cryptocurrency market using public exchange data and virtual orders.

## Key Features

The following features are planned for development:

- **Real-Time Market Data:** Consume live cryptocurrency market data through WebSocket connections.
- **Order Book Processing:** Maintain market depth and calculate best bid, best ask, mid-price, and spread.
- **Automated Market Making:** Generate virtual buy and sell quotes based on configurable spread and order-size parameters.
- **Inventory-Aware Strategy:** Adjust quote prices based on current inventory exposure.
- **Virtual Order Execution:** Simulate order placement, partial fills, cancellations, fees, and slippage.
- **Portfolio Management:** Track asset balances, average entry prices, realised and unrealised P&L.
- **Risk Management:** Enforce inventory limits, exposure limits, loss thresholds, and emergency pause controls.
- **Telegram Integration:** Monitor the simulator, inspect portfolio status, and receive risk alerts.
- **Performance Analytics:** Evaluate fill rates, spread capture, trading fees, and strategy performance.

## System Architecture

LiquidityPilot is designed as a modular monolithic application using Node.js and TypeScript.

```text
Public Exchange WebSocket
          |
          v
    Market Data Engine
          |
          v
     Order Book Manager
          |
          v
    Market-Making Strategy
          |
          v
       Risk Engine
          |
          v
  Virtual Execution Simulator
          |
          v
   Portfolio & P&L Manager
          |
          v
      PostgreSQL
          |
          v
   Telegram Bot / CLI
```

## Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | Core runtime |
| TypeScript | Type-safe application development |
| Express.js | REST API |
| WebSockets | Real-time market data |
| PostgreSQL | Persistent storage |
| Prisma | Database ORM |
| Redis & BullMQ | Caching and background jobs (planned) |
| Telegram Bot API | Monitoring and notifications |
| Vitest | Automated testing |
| Docker | Containerisation |

## Safety & Scope

- Uses publicly available market data.
- Executes virtual trades only.
- Does not connect to private exchange trading APIs.
- Does not manage real funds or place real orders.

## Engineering Goals

- Build an event-driven backend system.
- Understand market-making and liquidity management.
- Implement reliable real-time data processing.
- Design deterministic trading and risk-management logic.
- Develop robust testing and fault-handling mechanisms.
- Practise backend architecture and system design.

## Development Status

**Current Phase:** Project foundation and architecture.

Features will be documented as they are implemented and tested.