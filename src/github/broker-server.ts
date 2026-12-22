import { createServer, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import type { FileToolBroker } from "./file-broker.js";

export interface BrokerSession {
  url: string;
  token: string;
  broker: FileToolBroker;
  close(): Promise<void>;
}

/** Localhost broker so model children can read files without a GitHub token. */
export async function startBrokerServer(
  broker: FileToolBroker,
): Promise<BrokerSession> {
  const token = randomBytes(24).toString("hex");
  const server: Server = createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method !== "POST" || req.url !== "/tool") {
      send(404, { ok: false, error: "Not found." }); // pragma: allowlist secret
      return;
    }
    if (req.headers.authorization !== `Bearer ${token}`) {
      send(401, { ok: false, error: "Unauthorized." }); // pragma: allowlist secret
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buf.length;
        if (size > 16_384) {
          send(413, { ok: false, error: "Request too large." }); // pragma: allowlist secret
          return;
        }
        chunks.push(buf);
      }
      const payload = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        name?: unknown;
        arguments?: unknown;
      };
      if (typeof payload.name !== "string") {
        send(400, { ok: false, error: "Missing tool name." }); // pragma: allowlist secret
        return;
      }
      const text = await broker.call(payload.name, payload.arguments ?? {});
      send(200, { ok: true, text });
    } catch {
      send(400, { ok: false, error: "Invalid tool request." }); // pragma: allowlist secret
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => resolve());
    server.on("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw Error("File broker failed to bind.");
  return {
    url: `http://127.0.0.1:${address.port}`,
    token,
    broker,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
