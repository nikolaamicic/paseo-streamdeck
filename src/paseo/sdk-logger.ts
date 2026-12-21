import type { PaseoClientConfig, PaseoLogger } from "@getpaseo/client";
import { ownerSocketFactory, type WebSocketFactory } from "./owner-socket.ts";

/**
 * @getpaseo/client 0.15.4 logs through `config.logger`, defaulting to a
 * console logger that prints raw objects (errors, validation messages). This
 * replacement drops every argument and reports only the level, so nothing
 * from the SDK reaches logs as raw text. Debug/info are dropped.
 */
export type SdkLogLevel = "warn" | "error";

export function createSdkLogger(report: (level: SdkLogLevel) => void): PaseoLogger {
  return {
    debug: () => undefined,
    info: () => undefined,
    warn: () => {
      report("warn");
    },
    error: () => {
      report("error");
    },
  };
}

const CONNECT_TIMEOUT_MS = 5_000;

const LOOPBACK_HOSTS: readonly string[] = ["127.0.0.1", "localhost", "[::1]"];

/** Only a daemon on this Mac can be reached through its owner socket. */
export function isLoopbackUrl(url: string): boolean {
  try {
    return LOOPBACK_HOSTS.includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * `webSocketFactory` is a DaemonClient option that @getpaseo/client 0.15.4
 * leaves out of PaseoClientConfig; createPaseoClient passes the whole config
 * on to DaemonClient, so it takes effect.
 */
export type ClientConfig = PaseoClientConfig & {
  webSocketFactory?: WebSocketFactory;
};

/** Client configuration with the safe logger always installed. */
export function paseoClientConfig(url: string, report: (level: SdkLogLevel) => void): ClientConfig {
  return {
    url,
    connectTimeoutMs: CONNECT_TIMEOUT_MS,
    logger: createSdkLogger(report),
    ...(isLoopbackUrl(url) ? { webSocketFactory: ownerSocketFactory() } : {}),
  };
}
