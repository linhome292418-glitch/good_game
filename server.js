const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, randomBytes, scryptSync, timingSafeEqual } = require("node:crypto");
const WebSocket = require("ws");

const publicDir = path.join(__dirname, "public");
const accountsFile = path.join(__dirname, "accounts.json");
let accounts = {};
if (fs.existsSync(accountsFile)) {
  try {
    accounts = JSON.parse(fs.readFileSync(accountsFile, "utf8"));
  } catch {
    accounts = {};
  }
}
const sessions = new Map();

function normalizeName(name) {
  return String(name || "").trim().slice(0, 16).toLowerCase();
}

function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}

function verifyPassword(password, account) {
  const actual = Buffer.from(scryptSync(password, account.salt, 64).toString("hex"), "hex");
  const expected = Buffer.from(account.hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function saveAccounts() {
  fs.writeFileSync(accountsFile, JSON.stringify(accounts, null, 2));
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) body += chunk;
  if (body.length > 4096) throw new Error("Invalid request");
  return JSON.parse(body || "{}");
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://localhost");
  if (request.method === "POST" && url.pathname === "/api/auth") {
    readJson(request).then((data) => {
      const action = data.action === "login" ? "login" : "register";
      const name = normalizeName(data.name);
      const password = String(data.password || "");
      if (name.length < 2 || !/^[a-z0-9_-]+$/i.test(name)) {
        response.writeHead(400, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "名字需為 2 至 16 個英數字、底線或連字號" }));
        return;
      }
      if (password.length < 6 || password.length > 72) {
        response.writeHead(400, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "密碼需為 6 至 72 個字元" }));
        return;
      }

      if (action === "register") {
        if (accounts[name]) {
          response.writeHead(409, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ error: "此名字已被註冊" }));
          return;
        }
        accounts[name] = hashPassword(password);
        saveAccounts();
      } else if (!accounts[name] || !verifyPassword(password, accounts[name])) {
        response.writeHead(401, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: "名字或密碼錯誤" }));
        return;
      }

      const token = randomBytes(24).toString("hex");
      sessions.set(token, { name, expires: Date.now() + 24 * 60 * 60 * 1000 });
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ token, name }));
    }).catch(() => {
      response.writeHead(400, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "無效的登入資料" }));
    });
    return;
  }

  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.join(publicDir, path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, ""));

  fs.readFile(filePath, (error, data) => {
    if (error) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
    response.setHeader("Content-Type", types[path.extname(filePath)] || "application/octet-stream");
    response.end(data);
  });
});

const wss = new WebSocket.Server({ server });
const world = { clients: new Map(), sockets: new Set() };
const chatHistory = [];
const CHAT_HISTORY_LIMIT = 50;
const MAX_HEALTH = 60;
const WORLD_WIDTH = 1800;
const SHOT_DAMAGE = 20;
const SHOT_RANGE = 600;
const SHOT_COOLDOWN_MS = 250;
const RESPAWN_DELAY_MS = 3000;
const PLAYER_HITBOXES = [
  { offsetX: 0, offsetY: -17, radius: 11 },
  { offsetX: 0, offsetY: 3, radius: 12 },
];

function broadcast(message, except) {
  for (const client of world.sockets) {
    if (client.readyState === WebSocket.OPEN && client !== except) {
      client.send(JSON.stringify(message));
    }
  }
}

wss.on("connection", (socket) => {
  const id = randomUUID();
  let player = null;
  let authenticatedName = null;
  let lastChatAt = 0;
  let lastShotAt = 0;

  socket.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (message.type === "join") {
      const session = sessions.get(message.token);
      if (!session || session.expires < Date.now()) {
        socket.send(JSON.stringify({ type: "authError", error: "登入已過期，請重新登入" }));
        return;
      }
      authenticatedName = session.name;
      const palette = ["#4d78a8", "#a84f32", "#d4a72c", "#5f8a52", "#7a5b83", "#b86b45"];
      player = {
        id,
        name: authenticatedName,
        x: WORLD_WIDTH / 2 - 100 + Math.random() * 200,
        y: 240 + Math.random() * 120,
        facing: { x: 0, y: 1 },
        health: MAX_HEALTH,
        kills: 0,
        deadUntil: 0,
        color: palette[Math.floor(Math.random() * palette.length)],
      };
      world.clients.set(id, player);
      world.sockets.add(socket);

      socket.send(JSON.stringify({
        type: "joined",
        id,
        players: [...world.clients.values()],
        chatHistory,
      }));
      broadcast({ type: "playerJoined", player }, socket);
      return;
    }

    if (message.type === "chat" && player) {
      const text = typeof message.text === "string" ? message.text.trim() : "";
      const now = Date.now();
      if (!text || Array.from(text).length > 200 || now - lastChatAt < 500) return;

      lastChatAt = now;
      const chatMessage = { name: player.name, text, time: now };
      chatHistory.push(chatMessage);
      if (chatHistory.length > CHAT_HISTORY_LIMIT) chatHistory.shift();
      broadcast({ type: "chatMessage", message: chatMessage });
      return;
    }

    if (message.type === "move" && player) {
      if (player.health <= 0 || player.deadUntil > Date.now()) return;
      const x = Number(message.x);
      const y = Number(message.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      player.x = Math.max(60, Math.min(WORLD_WIDTH - 60, x));
      player.y = Math.max(210, Math.min(635, y));

      const facingX = Number(message.facing?.x);
      const facingY = Number(message.facing?.y);
      if (
        Number.isFinite(facingX) &&
        Number.isFinite(facingY) &&
        Math.abs(facingX) <= 1 &&
        Math.abs(facingY) <= 1 &&
        (facingX !== 0 || facingY !== 0)
      ) {
        const length = Math.hypot(facingX, facingY);
        player.facing = { x: facingX / length, y: facingY / length };
      }
      broadcast({ type: "playerMoved", id, x: player.x, y: player.y, facing: player.facing });
      return;
    }

    if (message.type === "fire" && player) {
      const now = Date.now();
      if (player.health <= 0 || player.deadUntil > now || now - lastShotAt < SHOT_COOLDOWN_MS) return;
      lastShotAt = now;
      const { x, y } = player.facing;
      const shot = {
        type: "shotFired",
        id,
        x: player.x + x * 18,
        y: player.y + y * 18,
        dx: x,
        dy: y,
      };
      broadcast(shot);

      let target = null;
      let nearestDistance = SHOT_RANGE;
      for (const candidate of world.clients.values()) {
        if (candidate.id === player.id || candidate.health <= 0 || candidate.deadUntil > now) continue;
        for (const hitbox of PLAYER_HITBOXES) {
          const offsetX = candidate.x + hitbox.offsetX - shot.x;
          const offsetY = candidate.y + hitbox.offsetY - shot.y;
          const distance = offsetX * x + offsetY * y;
          if (distance < 0 || distance > nearestDistance) continue;
          const perpendicularDistance = Math.abs(offsetX * y - offsetY * x);
          if (perpendicularDistance > hitbox.radius) continue;
          target = candidate;
          nearestDistance = distance;
        }
      }

      if (!target) return;

      target.health = Math.max(0, target.health - SHOT_DAMAGE);
      if (target.health > 0) {
        broadcast({ type: "playerHealth", id: target.id, health: target.health });
        return;
      }

      target.deadUntil = now + RESPAWN_DELAY_MS;
      target.kills = 0;
      player.kills += 1;
      broadcast({
        type: "playerDied",
        victimId: target.id,
        victimName: target.name,
        killerId: player.id,
        killerName: player.name,
        killerKills: player.kills,
        respawnAt: target.deadUntil,
      });

      const respawnAt = target.deadUntil;
      setTimeout(() => {
        if (world.clients.get(target.id) !== target || target.deadUntil !== respawnAt) return;
        target.x = 100 + Math.random() * (WORLD_WIDTH - 200);
        target.y = 230 + Math.random() * 380;
        target.facing = { x: 0, y: 1 };
        target.health = MAX_HEALTH;
        target.deadUntil = 0;
        broadcast({ type: "playerRespawned", player: target });
      }, RESPAWN_DELAY_MS);
    }
  });

  socket.on("close", () => {
    if (!player) return;
    world.clients.delete(id);
    world.sockets.delete(socket);
    broadcast({ type: "playerLeft", id });
  });
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, "0.0.0.0", () => {
  console.log(`Online move game running at http://localhost:${port}`);
});
