import { DurableObject } from "cloudflare:workers";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Health diagnostics: reports whether runtime configuration exists,
    // without exposing the token or any secret value.
    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        ok: true,
        service: "WAICI Remote Mirror relay",
        version: "worker-fix-3",
        accessTokenConfigured: Boolean(env.ACCESS_TOKEN),
        roomsBindingConfigured: Boolean(env.ROOMS)
      });
    }

    if (url.pathname === "/" && request.method === "GET") {
      return new Response("WAICI Remote Mirror relay is running", {
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
      });
    }

    if (!url.pathname.startsWith("/ws/")) {
      return new Response("Not found", { status: 404 });
    }

    if (request.method !== "GET") {
      return new Response("WebSocket endpoint requires GET", { status: 405 });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket upgrade required", {
        status: 426,
        headers: { "Upgrade": "websocket" }
      });
    }

    if (!env.ACCESS_TOKEN) {
      console.error("[WAICI] ACCESS_TOKEN secret is not configured");
      return new Response("Worker secret ACCESS_TOKEN is not configured", { status: 503 });
    }

    const supplied = url.searchParams.get("token") || "";
    if (supplied !== env.ACCESS_TOKEN) {
      console.warn("[WAICI] WebSocket rejected: ACCESS_TOKEN mismatch");
      return new Response("Unauthorized", { status: 401 });
    }

    if (!env.ROOMS) {
      console.error("[WAICI] ROOMS Durable Object binding is missing");
      return new Response("ROOMS Durable Object binding is not configured", { status: 503 });
    }

    let room;
    try {
      room = decodeURIComponent(url.pathname.slice(4));
    } catch {
      return new Response("Invalid room encoding", { status: 400 });
    }

    if (!room || room.length > 160 || !/^[A-Za-z0-9._:-]+$/.test(room)) {
      return new Response("Invalid room", { status: 400 });
    }

    try {
      const id = env.ROOMS.idFromName(room);
      const stub = env.ROOMS.get(id);
      return await stub.fetch(request);
    } catch (error) {
      console.error(`[WAICI] Durable Object handshake failed for room ${room}:`, error);
      return new Response("Durable Object handshake failed", { status: 500 });
    }
  }
};

// Hibernation-compatible Durable Object WebSocket relay.
export class MirrorRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
  }

  async fetch(request) {
    if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket upgrade required", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // Use the Durable Object Hibernation API so the object can sleep
    // without losing accepted WebSocket connections.
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      role: new URL(request.url).searchParams.get("role") || "unknown",
      connectedAt: Date.now()
    });

    // A small acknowledgement lets the dashboard confirm the handshake.
    server.send(JSON.stringify({ type: "relay-ready" }));

    const joiningRole = server.deserializeAttachment()?.role || "unknown";
    // If a viewer arrives, tell the Bridge to start capturing. If the Bridge
    // reconnects while viewers already exist, immediately tell it to resume.
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === server || peer.readyState !== WebSocket.OPEN) continue;
      const peerRole = peer.deserializeAttachment()?.role || "unknown";
      if (joiningRole === "viewer" && peerRole === "bridge") {
        try { peer.send(JSON.stringify({ type: "peer-status", role: "viewer", status: "joined" })); } catch {}
      } else if (joiningRole === "bridge" && peerRole === "viewer") {
        try { server.send(JSON.stringify({ type: "peer-status", role: "viewer", status: "joined" })); } catch {}
      }
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(sender, message) {
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === sender || peer.readyState !== WebSocket.OPEN) continue;
      try {
        peer.send(message);
      } catch (error) {
        console.warn("[WAICI] Failed forwarding a WebSocket message:", error);
      }
    }
  }

  async webSocketClose(ws, code, reason) {
    const attachment = ws.deserializeAttachment() || {};
    if (attachment.role === "viewer") {
      const viewersRemain = this.ctx.getWebSockets().some(peer => {
        if (peer === ws || peer.readyState !== WebSocket.OPEN) return false;
        return (peer.deserializeAttachment()?.role || "unknown") === "viewer";
      });
      const status = viewersRemain ? "joined" : "left";
      for (const peer of this.ctx.getWebSockets()) {
        if (peer === ws || peer.readyState !== WebSocket.OPEN) continue;
        if ((peer.deserializeAttachment()?.role || "unknown") === "bridge") {
          try { peer.send(JSON.stringify({ type: "peer-status", role: "viewer", status })); } catch {}
        }
      }
    }
    console.log(`[WAICI] WebSocket closed (${code}): ${reason || ""}`);
  }

  async webSocketError(ws, error) {
    console.warn("[WAICI] WebSocket error:", error);
  }
}
