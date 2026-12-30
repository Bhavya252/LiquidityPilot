
import WebSocket from "ws";


import { connectToBinance } from "./market-data/binance-trade-stream.js";
import {
  connectToBinanceBookTicker,
  fetchInitialBinanceMidPrice,
} from "./market-data/binance-book-ticker.js";

import { SimulationLock } from "./database/simulation-lock.js";
import { pool } from "./database/connection.js";

import { strategyConfig } from "./strategy/strategy-config.js";
import { MarketMakingStrategy } from "./strategy/market-making-strategy.js";

import { VirtualOrderManager } from "./execution/virtual-order-manager.js";
import { VirtualMatchingEngine } from "./execution/virtual-matching-engine.js";
import { VirtualExecutionEngine } from "./execution/virtual-execution-engine.js";
import { StrategyExecutionCoordinator } from "./execution/strategy-execution-coordinator.js";

import { PortfolioManager } from "./portfolio/portfolio-manager.js";
import { RiskManager } from "./risk/risk-manager.js";
import type { RiskState } from "./risk/types.js";

import { SimulationRepository } from "./database/repositories/simulation.repository.js";
import type { Simulation } from "./database/repositories/simulation.repository.js";

import {
  ExecutionPersistenceService,
  ExecutionPersistenceError,
} from "./database/services/execution-persistence.service.js";
import { SimulationRecoveryService } from "./database/services/simulation-recovery.service.js";
import { RiskStatePersistenceService } from "./database/services/risk-state-persistence.service.js";
import { SimulationLifecycleService } from "./database/services/simulation-lifecycle.service.js";

import { portfolioConfig, riskConfig } from "./config/simulation-config.js";

import type { InventoryConfig } from "./strategy/types.js";

import { InFlightTaskTracker } from "./shared/in-flight-task-tracker.js";

async function main(): Promise<void> {
  console.log("Starting LiquidityPilot...");

  const simulationLock = new SimulationLock();
  const inFlightTasks = new InFlightTaskTracker();

  let bookTickerSocket: WebSocket | null = null;
  let tradeSocket: WebSocket | null = null;

  let isShuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;

  let resolveStartupFinished!: () => void;

  const startupFinished = new Promise<void>((resolve) => {
    resolveStartupFinished = resolve;
  });

  let startupResolved = false;

  const markStartupFinished = (): void => {
    if (startupResolved) {
      return;
    }

    startupResolved = true;
    console.log("[SHUTDOWN DEBUG] Startup marked as finished.");
    resolveStartupFinished();
  };

  let flushRiskPersistence: () => Promise<void> = async () => {};
  let activeSimulationId: string | null = null;
  let lifecycleService: SimulationLifecycleService | null = null;
  let riskPersistenceFailed = false;
  let executionPersistenceFailed = false;

  const closeSocket = async (
    socket: WebSocket | null,
    socketName: string,
  ): Promise<void> => {
    if (!socket || socket.readyState === WebSocket.CLOSED) {
      console.log(`[SHUTDOWN] ${socketName} is already closed or unavailable.`);
      return;
    }

    console.log(`[SHUTDOWN] Closing ${socketName}...`);

    await new Promise<void>((resolve) => {
      let settled = false;

      const finish = (): void => {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timeout);
        socket.off("close", finish);
        resolve();
      };

      const timeout = setTimeout(() => {
        console.warn(
          `[SHUTDOWN] ${socketName} did not close in time. Terminating it.`,
        );

        socket.terminate();
        finish();
      }, 3000);

      socket.once("close", finish);

      if (socket.readyState === WebSocket.CONNECTING) {
        socket.terminate();
      } else {
        socket.close();
      }
    });

    console.log(`[SHUTDOWN] ${socketName} closed.`);
  };

  
const shutdown = (reason: string): Promise<void> => {
  console.log("[SHUTDOWN DEBUG] Entered shutdown() function.");

  if (shutdownPromise) {
    console.log("[SHUTDOWN DEBUG] Existing shutdown promise found.");
    return shutdownPromise;
  }

  console.log("[SHUTDOWN DEBUG] Setting isShuttingDown = true.");
  isShuttingDown = true;

  console.log("[SHUTDOWN DEBUG] Creating shutdown promise.");

  shutdownPromise = (async (): Promise<void> => {
    console.log("[SHUTDOWN DEBUG] Async shutdown body started.");
    console.log(`\n${reason}. Shutting down LiquidityPilot...`);

    // 1. Wait for startup to finish.
    try {
      console.log("[SHUTDOWN DEBUG] Waiting for startup...");
      await startupFinished;
      console.log("[SHUTDOWN DEBUG] Startup wait completed.");
    } catch (error) {
      console.error("[SHUTDOWN DEBUG] Startup wait failed:", error);
    }

    // 2. Close WebSocket connections.
    try {
      console.log("[SHUTDOWN DEBUG] Closing WebSockets...");

      await Promise.all([
        closeSocket(bookTickerSocket, "Binance Book Ticker socket"),
        closeSocket(tradeSocket, "Binance Trade socket"),
      ]);

      console.log("[SHUTDOWN DEBUG] WebSockets closed.");
    } catch (error) {
      console.error("[SHUTDOWN DEBUG] WebSocket cleanup failed:", error);
    }

    // 3. Wait for callbacks already in progress.
    try {
      console.log("[SHUTDOWN DEBUG] Waiting for in-flight callbacks...");

      await inFlightTasks.waitForAll();

      console.log("[SHUTDOWN DEBUG] In-flight callbacks completed.");
    } catch (error) {
      console.error("[SHUTDOWN DEBUG] In-flight callback wait failed:", error);
    }

    // 4. Flush pending risk-state persistence.
    try {
      console.log("[SHUTDOWN DEBUG] Flushing risk persistence...");

      await flushRiskPersistence();

      console.log("[SHUTDOWN DEBUG] Risk persistence flushed.");
    } catch (error) {
      console.error("[SHUTDOWN DEBUG] Risk persistence flush failed:", error);
    }

    // 5. Mark the simulation as STOPPED for an intentional shutdown.
    const simulationIdToStop = activeSimulationId;
    const lifecycleServiceForShutdown = lifecycleService;

    const isGracefulSignal =
      reason === "Received SIGINT" || reason === "Received SIGTERM";

    if (
      isGracefulSignal &&
      !riskPersistenceFailed &&
      simulationIdToStop &&
      lifecycleServiceForShutdown
    ) {
      try {
        console.log(
          `[SHUTDOWN DEBUG] Stopping simulation ${simulationIdToStop}...`,
        );

        await lifecycleServiceForShutdown.stopSimulation(
          simulationIdToStop,
        );

        console.log(
          `[SHUTDOWN DEBUG] Simulation ${simulationIdToStop} marked STOPPED.`,
        );
      } catch (error) {
        console.error(
          "[SHUTDOWN DEBUG] Failed to stop simulation:",
          error,
        );
      }
    } else {
      console.log("[SHUTDOWN DEBUG] Simulation stop skipped.", {
        reason,
        isGracefulSignal,
        simulationIdToStop,
        lifecycleServiceAvailable: Boolean(lifecycleServiceForShutdown),
      });
    }

    // 6. Release the simulation lock.
    try {
      console.log("[SHUTDOWN DEBUG] Releasing simulation lock...");

      await simulationLock.release();

      console.log("[SHUTDOWN DEBUG] Simulation lock released.");
    } catch (error) {
      console.error("[SHUTDOWN DEBUG] Simulation lock release failed:", error);
    }

    // 7. Close PostgreSQL connection pool.
    try {
      console.log("[SHUTDOWN DEBUG] Closing PostgreSQL pool...");

      await pool.end();

      console.log("[SHUTDOWN DEBUG] PostgreSQL pool closed.");
    } catch (error) {
      console.error("[SHUTDOWN DEBUG] PostgreSQL pool close failed:", error);
    }

    console.log("[SHUTDOWN DEBUG] Shutdown completed.");
  })();

  console.log("[SHUTDOWN DEBUG] Shutdown promise created.");

  return shutdownPromise;
};



const handleShutdownSignal = (signal: "SIGINT" | "SIGTERM"): void => {
  console.log(`[SHUTDOWN DEBUG] ${signal} handler entered.`);

  const reason =
    signal === "SIGINT" ? "Received SIGINT" : "Received SIGTERM";

  console.log("[SHUTDOWN DEBUG] Calling shutdown()...");

  try {
    const result = shutdown(reason);

    console.log("[SHUTDOWN DEBUG] shutdown() returned.");

    result
      .then(() => {
        console.log("[SHUTDOWN DEBUG] Shutdown promise resolved.");
        process.exitCode = 0;
      })
      .catch((error: unknown) => {
        console.error("[SHUTDOWN DEBUG] Shutdown promise rejected:", error);
        process.exitCode = 1;
      });
  } catch (error) {
    console.error(
      "[SHUTDOWN DEBUG] Synchronous shutdown error:",
      error,
    );
    process.exitCode = 1;
  }
};

  try {
    // Acquire exclusive ownership before accessing simulation state.
    await simulationLock.acquire();

    console.log("Simulation lock acquired.");

    process.once("SIGINT", () => handleShutdownSignal("SIGINT"));
    process.once("SIGTERM", () => handleShutdownSignal("SIGTERM"));

    const simulationRepository = new SimulationRepository();
    const recoveryService = new SimulationRecoveryService();
    const riskStatePersistenceService = new RiskStatePersistenceService();

    const initializedLifecycleService = new SimulationLifecycleService(
      simulationRepository,
    );

    lifecycleService = initializedLifecycleService;

    const orderManager = new VirtualOrderManager();
    const matchingEngine = new VirtualMatchingEngine();

    const executionEngine = new VirtualExecutionEngine(
      orderManager,
      matchingEngine,
    );

    let simulation: Simulation;
    let portfolioManager!: PortfolioManager;
    let activePortfolioConfig = portfolioConfig;
    let recoveredRiskState: RiskState | null = null;
    let initialRiskEquity: number | null = null;

    // Select a simulation.
    let simulationId = process.env.SIMULATION_ID?.trim() || null;

    if (!simulationId) {
      const runningSimulations =
        await simulationRepository.findRunningSimulations();

      if (runningSimulations.length > 1) {
        const existingIds = runningSimulations
          .map((existingSimulation) => existingSimulation.id)
          .join(", ");

        throw new Error(
          `Cannot automatically recover because multiple RUNNING simulations exist: ${existingIds}. ` +
            "Set SIMULATION_ID to select the simulation to recover.",
        );
      }

      if (runningSimulations.length === 1) {
        simulationId = runningSimulations[0]!.id;

        console.log(
          "Found an existing RUNNING simulation. Automatically recovering:",
          simulationId,
        );
      }
    }

    if (simulationId) {
      console.log("Attempting to recover simulation:", simulationId);

      const recovery = await recoveryService.loadSimulation(simulationId);

      if (isShuttingDown) {
        throw new Error("Startup cancelled because shutdown was requested.");
      }

      if (
        recovery.simulation.status !== "RUNNING" &&
        recovery.simulation.status !== "STOPPED"
      ) {
        throw new Error(
          `Cannot resume simulation with status: ${recovery.simulation.status}. ` +
            "Only RUNNING or STOPPED simulations can be recovered.",
        );
      }

      if (!recovery.riskState) {
        throw new Error(
          "Risk state is missing for this simulation; cannot safely resume.",
        );
      }

      simulation = recovery.simulation;
      activeSimulationId = simulation.id;

      activePortfolioConfig = recovery.portfolioConfig;
      recoveredRiskState = recovery.riskState;

      portfolioManager = recoveryService.restoreState(
        recovery,
        orderManager,
        executionEngine,
      );

      if (simulation.status === "STOPPED") {
        if (isShuttingDown) {
          throw new Error(
            "Startup cancelled before the stopped simulation could be resumed.",
          );
        }

        await initializedLifecycleService.resumeSimulation(simulation.id);

        simulation = {
          ...simulation,
          status: "RUNNING",
          ended_at: null,
        };

        console.log("Previously stopped simulation resumed.");
      }

      console.log("Simulation recovered:", simulation.id);
      console.log("Restored orders:", recovery.orders.length);
      console.log("Restored fills:", recovery.fills.length);
      console.log("Restored risk state:", recoveredRiskState);
    } else {
      if (isShuttingDown) {
        throw new Error("Startup cancelled because shutdown was requested.");
      }

      const initialMidPrice = await fetchInitialBinanceMidPrice();

      if (isShuttingDown) {
        throw new Error("Startup cancelled because shutdown was requested.");
      }

      portfolioManager = new PortfolioManager(activePortfolioConfig);

      initialRiskEquity =
        portfolioManager.getSnapshot(initialMidPrice).totalEquity;

      simulation = await simulationRepository.createSimulation(
        activePortfolioConfig,
      );

      activeSimulationId = simulation.id;

      console.log("Initial Binance midpoint:", initialMidPrice);
      console.log("Initial portfolio equity:", initialRiskEquity);
      console.log("New simulation created:", simulation.id);
    }

    const inventoryConfig: InventoryConfig = {
      targetInventory: 0.05,
      maxInventoryDeviation: 0.03,
      maxInventorySkewBps: 10,
    };

    const strategy = new MarketMakingStrategy(
      strategyConfig,
      inventoryConfig,
    );

    const initialEquity =
      recoveredRiskState?.currentEquity ?? initialRiskEquity;

    if (initialEquity === null) {
      throw new Error(
        "Initial risk equity is unavailable. Cannot safely start simulation.",
      );
    }

    const riskManager = new RiskManager(
      riskConfig,
      recoveredRiskState?.currentEquity ?? initialEquity,
      activePortfolioConfig.feeRate,
    );

    if (recoveredRiskState) {
      riskManager.restoreCheckpoint(recoveredRiskState);
    }

    // Serialize risk-state writes and fail closed if persistence fails.
    let riskPersistenceQueue: Promise<void> = Promise.resolve();

    const persistRiskState = (): Promise<void> => {
      if (riskPersistenceFailed) {
        return Promise.reject(
          new Error("Risk-state persistence has already failed."),
        );
      }

      riskPersistenceQueue = riskPersistenceQueue.then(async () => {
        await riskStatePersistenceService.persist(
          simulation.id,
          riskManager.createCheckpoint(),
        );
      });

      riskPersistenceQueue = riskPersistenceQueue.catch(
        async (error: unknown) => {
          if (!riskPersistenceFailed) {
            riskPersistenceFailed = true;
            isShuttingDown = true;

            console.error(
              "[CRITICAL] Risk-state persistence failed. Stopping simulation.",
              error,
            );

            try {
              // main() already owns the simulation advisory lock.
              // Call the repository directly; do not acquire another lock.
              const failedSimulation =
                await simulationRepository.failSimulation(simulation.id);

              if (!failedSimulation) {
                console.error(
                  "[CRITICAL] Could not mark simulation FAILED. " +
                    "It may no longer have RUNNING status.",
                );
              } else {
                console.error(
                  `[CRITICAL] Simulation ${simulation.id} marked FAILED.`,
                );
              }
            } catch (failureError) {
              console.error(
                "[CRITICAL] Failed to persist simulation FAILED status:",
                failureError,
              );
            }

            // Do not await shutdown here: this may run inside a tracked callback,
            // and shutdown waits for all tracked callbacks to finish.
            void shutdown("Risk-state persistence failure").catch(
              (shutdownError: unknown) => {
                console.error(
                  "[CRITICAL] Shutdown failed:",
                  shutdownError,
                );
                process.exitCode = 1;
              },
            );
          }

          throw error;
        },
      );

      return riskPersistenceQueue;
    };

    flushRiskPersistence = async () => {
      await riskPersistenceQueue;
    };

    const handleExecutionPersistenceFailure = async (
      error: ExecutionPersistenceError,
    ): Promise<void> => {
      if (executionPersistenceFailed) {
        return;
      }

      executionPersistenceFailed = true;
      isShuttingDown = true;

      console.error(
        "[CRITICAL] Execution persistence failed. Stopping simulation.",
        error.cause,
      );

      try {
        // main() already owns the simulation advisory lock.
        // Use the repository directly to avoid acquiring another lock.
        const failedSimulation =
          await simulationRepository.failSimulation(simulation.id);

        if (!failedSimulation) {
          console.error(
            "[CRITICAL] Could not mark simulation FAILED. " +
              "It may no longer have RUNNING status.",
          );
        } else {
          console.error(
            `[CRITICAL] Simulation ${simulation.id} marked FAILED.`,
          );
        }
      } catch (failureError) {
        console.error(
          "[CRITICAL] Failed to persist simulation FAILED status:",
          failureError,
        );
      }

      // Do not await shutdown from inside a tracked callback.
      // Shutdown itself waits for tracked callbacks to finish.
      void shutdown("Execution persistence failure").catch(
        (shutdownError: unknown) => {
          console.error(
            "[CRITICAL] Shutdown failed:",
            shutdownError,
          );
          process.exitCode = 1;
        },
      );
    };

    await persistRiskState();

    if (isShuttingDown) {
      throw new Error("Startup cancelled because shutdown was requested.");
    }

    console.log("Risk state persistence initialized.");

    const persistenceService = new ExecutionPersistenceService();

    const coordinator = new StrategyExecutionCoordinator(
      strategy,
      orderManager,
      executionEngine,
      simulation.id,
      persistenceService,
      0.5,
      portfolioManager,
      riskManager,
    );

    let tradeStreamStarted = false;

    let lastLoggedBid: number | null = null;
    let lastLoggedAsk: number | null = null;
    let latestMidPrice: number | null = null;

    bookTickerSocket = connectToBinanceBookTicker((midPrice) =>
      inFlightTasks.track(async () => {
        if (isShuttingDown) {
          return;
        }

        try {
          latestMidPrice = midPrice;

          const updatedOrders = await coordinator.updateQuotes(
            midPrice,
            portfolioManager.getState().assetBalance,
          );

          await persistRiskState();

          const { buyOrder, sellOrder } = updatedOrders;

          if (
            buyOrder?.price !== lastLoggedBid ||
            sellOrder?.price !== lastLoggedAsk
          ) {
            console.log("Updated market-making quotes:", {
              midPrice,
              buyPrice: buyOrder?.price ?? "REJECTED",
              sellPrice: sellOrder?.price ?? "REJECTED",
            });

            lastLoggedBid = buyOrder?.price ?? null;
            lastLoggedAsk = sellOrder?.price ?? null;
          }

          if (!tradeStreamStarted && !isShuttingDown) {
            tradeStreamStarted = true;

            tradeSocket = connectToBinance((trade) =>
              inFlightTasks.track(async () => {
                if (isShuttingDown) {
                  return;
                }

                try {
                  const fills = await coordinator.processTrade(trade);

                  await persistRiskState();

                  if (fills.length > 0) {
                    console.log("New virtual fills:", fills);
                    console.log("Updated orders:", coordinator.getAllOrders());

                    if (latestMidPrice !== null) {
                      console.log(
                        "Updated portfolio:",
                        portfolioManager.getSnapshot(latestMidPrice),
                      );
                    }

                    console.log("Risk status:", riskManager.getState());
                  }
                } catch (error) {
                  if (error instanceof ExecutionPersistenceError) {
                    await handleExecutionPersistenceFailure(error);
                    return;
                  }

                  console.error("Trade processing failed:", error);
                }
              }),
            );
          }
        } catch (error) {
          if (error instanceof ExecutionPersistenceError) {
            await handleExecutionPersistenceFailure(error);
            return;
          }

          console.error("Quote update failed:", error);
        }
      }),
    );

    console.log("LiquidityPilot market streams started.");
  } catch (error) {
    markStartupFinished();

    console.error("[STARTUP] Startup failed:", error);

    await shutdown("Startup failure");

    throw error;
  } finally {
    markStartupFinished();
  }
}

main().catch((error: unknown) => {
  console.error("Failed to start LiquidityPilot:", error);
  process.exitCode = 1;
});
