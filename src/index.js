const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8",
               "cache-control": "no-store" }
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Public health check: confirms that this WAICI code is deployed.
    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        ok: true,
        service: "WAICI Remote Mirror relay",
        version: "worker-fix-1"
      });
    }

    if (url.pathname === "/" && request.method === "GET") {
      return new Response("WAICI Remote Mirror relay is running", {
        headers: { "content-type": "text/plain; charset=utf-8",
                   "cache-control": "no-store" }
      });
    }

    if (!url.pathname.startsWith("/ws/")) {
      return new Response("Not found", { status: 404 });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket upgrade required", {
        status: 426,
        headers: { "Upgrade": "websocket" }
      });
    }

    if (!env.ACCESS_TOKEN) {
      return new Response("Worker secret ACCESS_TOKEN is not configured", {
        status: 503
      });
    }

    const supplied = url.searchParams.get("token") || "";
    if (supplied !== env.ACCESS_TOKEN) {
      return new Response("Unauthorized", { status: 401 });
    }

    const room = decodeURIComponent(url.pathname.slice(4));
    if (!room || room.length > 160 || !/^[A-Za-z0-9._:-]+$/.test(room)) {
      return new Response("Invalid room", { status: 400 });
    }

    const id = env.ROOMS.idFromName(room);
    return env.ROOMS.get(id).fetch(request);
  }
};

export class MirrorRoom {
  constructor(state) {
    this.state = state;
    this.sessions = new Set();
  }

  async fetch(request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket required", { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const session = { ws: server };
    this.sessions.add(session);

    server.addEventListener("message", event => {
      for (const peer of this.sessions) {
        if (peer === session || peer.ws.readyState !== 1) continue;
        try {
          peer.ws.send(event.data);
        } catch {
          this.sessions.delete(peer);
        }
      }
    });

    const remove = () => this.sessions.delete(session);
    server.addEventListener("close", remove);
    server.addEventListener("error", remove);

    return new Response(null, { status: 101, webSocket: client });
  }
}

