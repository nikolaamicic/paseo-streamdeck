import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { PaseoClientConfig, PaseoLogger } from "@getpaseo/client";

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

/** Only a daemon on this Mac may be handed this Mac's credential. */
export function isLoopbackUrl(url: string): boolean {
  try {
    return LOOPBACK_HOSTS.includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * The token a password-protected daemon accepts from clients on its own Mac,
 * the same one the `paseo` CLI uses. Read on every connect: the daemon may
 * rewrite it. A missing or unreadable file means "no credential", and the
 * daemon then answers as it would to any client without one.
 */
export async function readLocalCredential(
  paseoHome: string = process.env["PASEO_HOME"] ?? join(homedir(), ".paseo"),
): Promise<string | undefined> {
  try {
    const token = (await readFile(join(paseoHome, "local-credential"), "utf8")).trim();
    return token === "" ? undefined : token;
  } catch {
    return undefined;
  }
}

/**
 * `localCredential` is a DaemonClient option that @getpaseo/client 0.15.4
 * leaves out of PaseoClientConfig; createPaseoClient passes the whole config
 * on to DaemonClient, so it takes effect.
 */
export type ClientConfig = PaseoClientConfig & {
  localCredential?: () => Promise<string | undefined>;
};

/** Client configuration with the safe logger always installed. */
export function paseoClientConfig(url: string, report: (level: SdkLogLevel) => void): ClientConfig {
  return {
    url,
    connectTimeoutMs: CONNECT_TIMEOUT_MS,
    logger: createSdkLogger(report),
    ...(isLoopbackUrl(url) ? { localCredential: () => readLocalCredential() } : {}),
  };
}
