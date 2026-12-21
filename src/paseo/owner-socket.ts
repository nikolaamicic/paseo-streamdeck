import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";

/**
 * Since 0.22.0 the daemon no longer accepts a local credential over TCP.
 * Clients of the same user connect without a password through a private Unix
 * socket instead, whose path the daemon publishes in `paseo.pid`.
 */
export type OwnerSocket =
  /** The daemon at this address publishes a socket. */
  | { readonly kind: "socket"; readonly path: string }
  /** No socket for this address (older daemon, another port): use TCP. */
  | { readonly kind: "none" }
  /** The daemon holds its lock but has not published where it listens. */
  | { readonly kind: "starting" };

const NONE: OwnerSocket = { kind: "none" };

export function defaultPaseoHome(): string {
  return process.env["PASEO_HOME"] ?? join(homedir(), ".paseo");
}

function portOf(address: string): string | undefined {
  return /:(\d+)$/.exec(address)?.[1];
}

export function findOwnerSocket(url: string, paseoHome: string = defaultPaseoHome()): OwnerSocket {
  let record: unknown;
  try {
    record = JSON.parse(readFileSync(join(paseoHome, "paseo.pid"), "utf8"));
  } catch {
    return NONE;
  }
  if (typeof record !== "object" || record === null) return NONE;
  const listen = "listen" in record ? record.listen : undefined;
  const ownerEndpoint = "ownerEndpoint" in record ? record.ownerEndpoint : undefined;
  if (typeof listen !== "string") return { kind: "starting" };
  // Another daemon on this Mac must not be swapped for the one in paseo.pid.
  const port = portOf(listen);
  if (port === undefined || port !== (new URL(url).port || "80")) return NONE;
  if (typeof ownerEndpoint !== "string" || !ownerEndpoint.startsWith("/")) return NONE;
  return { kind: "socket", path: ownerEndpoint };
}

/** The shape of DaemonClient's `webSocketFactory` option. */
export type WebSocketFactory = (
  url: string,
  options?: { headers?: Record<string, string>; protocols?: string[] },
) => WebSocket | globalThis.WebSocket;

/**
 * Looks the socket up on every connect, because the daemon may move it when it
 * restarts. While the daemon starts this throws, which the client answers with
 * a reconnect; trying TCP then could end in a final authentication failure.
 */
export function ownerSocketFactory(paseoHome?: string): WebSocketFactory {
  return (url, options) => {
    const owner = findOwnerSocket(url, paseoHome);
    if (owner.kind === "starting") throw new Error("Daemon is starting");
    if (owner.kind === "none") return new globalThis.WebSocket(url, options?.protocols);
    return new WebSocket(`ws+unix://${owner.path}:${new URL(url).pathname}`, options?.protocols, {
      ...(options?.headers === undefined ? {} : { headers: options.headers }),
    });
  };
}
