import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer } from "ws";
import { findOwnerSocket, ownerSocketFactory } from "../../src/paseo/owner-socket.ts";
import { paseoClientConfig } from "../../src/paseo/sdk-logger.ts";

const URL_6767 = "ws://127.0.0.1:6767/ws";

async function withHome(run: (home: string) => Promise<void>): Promise<void> {
  const home = await mkdtemp(join(tmpdir(), "psd-"));
  try {
    await run(home);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

const publish = (home: string, record: unknown) =>
  writeFile(join(home, "paseo.pid"), JSON.stringify(record));

describe("findOwnerSocket", () => {
  it("finds the socket only for the port the daemon listens on", async () => {
    await withHome(async (home) => {
      await publish(home, { listen: "0.0.0.0:6767", ownerEndpoint: "/run/owner.sock" });
      assert.deepEqual(findOwnerSocket(URL_6767, home), {
        kind: "socket",
        path: "/run/owner.sock",
      });
      assert.deepEqual(findOwnerSocket("ws://127.0.0.1:7000/ws", home), { kind: "none" });
    });
  });

  it("uses TCP without a usable record or for a daemon that publishes no socket", async () => {
    await withHome(async (home) => {
      assert.deepEqual(findOwnerSocket(URL_6767, home), { kind: "none" });
      await writeFile(join(home, "paseo.pid"), "{");
      assert.deepEqual(findOwnerSocket(URL_6767, home), { kind: "none" });
      await publish(home, { listen: "127.0.0.1:6767" });
      assert.deepEqual(findOwnerSocket(URL_6767, home), { kind: "none" });
    });
  });

  it("reports a daemon that has not published its address as starting", async () => {
    await withHome(async (home) => {
      await publish(home, { pid: 1, listen: null });
      assert.deepEqual(findOwnerSocket(URL_6767, home), { kind: "starting" });
      assert.throws(() => ownerSocketFactory(home)(URL_6767), /starting/);
    });
  });
});

describe("ownerSocketFactory", () => {
  it("connects through the published socket at the path of the address", async () => {
    await withHome(async (home) => {
      const path = join(home, "o.sock");
      const http = createServer();
      const server = new WebSocketServer({ server: http });
      await new Promise<void>((resolve) => http.listen(path, resolve));
      try {
        await publish(home, { listen: "0.0.0.0:6767", ownerEndpoint: path });
        const requested = new Promise<string | undefined>((resolve) => {
          server.on("connection", (_socket, request) => {
            resolve(request.url);
          });
        });
        const client = ownerSocketFactory(home)(URL_6767);
        const opened = new Promise<void>((resolve) => {
          client.onopen = () => {
            resolve();
          };
        });
        assert.equal(await requested, "/ws");
        await opened;
        client.close();
      } finally {
        for (const socket of server.clients) socket.terminate();
        server.close();
        http.close();
      }
    });
  });

  it("is installed for a daemon on this Mac only", () => {
    const factoryFor = (url: string) => paseoClientConfig(url, () => undefined).webSocketFactory;
    assert.equal(typeof factoryFor(URL_6767), "function");
    assert.equal(factoryFor("ws://192.168.1.20:6767/ws"), undefined);
  });
});
