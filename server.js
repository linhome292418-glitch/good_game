const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, randomBytes, scryptSync, timingSafeEqual } = require("node:crypto");
const WebSocket = require("ws");
const gameWorld = require("./public/world.js");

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
    const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp" };
    response.setHeader("Content-Type", types[path.extname(filePath)] || "application/octet-stream");
    response.end(data);
  });
});

const wss = new WebSocket.Server({ server });
const world = { clients: new Map(), npcs: new Map(), sockets: new Set() };
const trees = new Map(gameWorld.forestTrees.map((tree) => [tree.id, { ...tree, durability: 3 }]));
const woodDrops = new Map();
const chatHistory = [];
const CHAT_HISTORY_LIMIT = 50;
const MAX_HEALTH = 60;
const NPC_HEALTH = 40;
const NPC_COUNT = 8;
const WORLD_WIDTH = gameWorld.width;
const SHOT_DAMAGE = 20;
const SHOT_RANGE = 600;
const SHOT_COOLDOWN_MS = 250;
const RESPAWN_DELAY_MS = 3000;
const NPC_RESPAWN_DELAY_MS = 5000;
const NPC_UPDATE_INTERVAL_MS = 100;
const NPC_NAMES = ["柯比", "波特萊爾", "川普", "勒布朗", "麥克", "小富", "亞瑟", "崔佛"];
const PLAYER_HITBOXES = [
  { offsetX: 0, offsetY: -17, radius: 11 },
  { offsetX: 0, offsetY: 3, radius: 12 },
];
const NPC_HITBOXES = [
  { offsetX: 0, offsetY: -17, radius: 11 },
  { offsetX: 0, offsetY: 3, radius: 12 },
];
const NPC_COLORS = ["#8b5a36", "#56745a", "#9a7642", "#765476", "#527080", "#a05b43"];

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function randomWalkablePosition(mapId, minX, maxX, minY, maxY) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const position = { x: randomBetween(minX, maxX), y: randomBetween(minY, maxY) };
    if (gameWorld.isWalkable(position.x, position.y, mapId)) return position;
  }
  return mapId === "town" ? { ...gameWorld.plaza } : { x: WORLD_WIDTH / 2, y: gameWorld.originalHeight / 2 };
}

function chooseNpcDirection(npc, now) {
  if (Math.random() < 0.2) {
    npc.direction = { x: 0, y: 0 };
    npc.decisionAt = now + 2000;
    return;
  }

  const angle = Math.random() * Math.PI * 2;
  npc.direction = { x: Math.cos(angle), y: Math.sin(angle) };
  npc.speed = randomBetween(35, 65);
  npc.decisionAt = now + randomBetween(1000, 3000);
}

function createNpc(index) {
  const position = randomWalkablePosition("town", 80, WORLD_WIDTH - 80, gameWorld.minY + 10, gameWorld.maxY - 10);
  const npc = {
    id: `npc-${index + 1}`,
    type: "npc",
    name: NPC_NAMES[index],
    ...position,
    facing: { x: 1, y: 0 },
    direction: { x: 0, y: 0 },
    speed: 0,
    decisionAt: 0,
    health: NPC_HEALTH,
    deadUntil: 0,
    color: NPC_COLORS[index % NPC_COLORS.length],
  };
  chooseNpcDirection(npc, Date.now());
  return npc;
}

function publicNpcState(npc) {
  return {
    id: npc.id,
    type: npc.type,
    name: npc.name,
    x: npc.x,
    y: npc.y,
    facing: npc.facing,
    health: npc.health,
    deadUntil: npc.deadUntil,
    color: npc.color,
  };
}

for (let index = 0; index < NPC_COUNT; index += 1) {
  const npc = createNpc(index);
  world.npcs.set(npc.id, npc);
}

function broadcast(message, except) {
  for (const client of world.sockets) {
    if (client.readyState === WebSocket.OPEN && client !== except) {
      client.send(JSON.stringify(message));
    }
  }
}

function broadcastToMap(message, mapId) {
  for (const client of world.sockets) {
    if (client.readyState === WebSocket.OPEN && world.clients.get(client.playerId)?.mapId === mapId) {
      client.send(JSON.stringify(message));
    }
  }
}

wss.on("connection", (socket) => {
  const id = randomUUID();
  socket.playerId = id;
  let player = null;
  let authenticatedName = null;
  let lastChatAt = 0;
  let lastShotAt = 0;
  let lastChopAt = 0;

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
      const position = randomWalkablePosition("town", gameWorld.plaza.x - 100, gameWorld.plaza.x + 100,
        gameWorld.plaza.y - 60, gameWorld.plaza.y + 60);
      player = {
        id,
        name: authenticatedName,
        mapId: "town",
        ...position,
        facing: { x: 0, y: 1 },
        health: MAX_HEALTH,
        kills: 0,
        deadUntil: 0,
        equippedItem: "gun",
        color: palette[Math.floor(Math.random() * palette.length)],
      };
      world.clients.set(id, player);
      world.sockets.add(socket);

      socket.send(JSON.stringify({
        type: "joined",
        id,
        players: [...world.clients.values()],
        npcs: [...world.npcs.values()].map(publicNpcState),
        chatHistory,
        wood: accounts[authenticatedName].wood ?? 0,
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

    if (message.type === "equipItem" && player) {
      if (message.item !== "gun" && message.item !== "axe") {
        socket.send(JSON.stringify({ type: "equipmentError", error: "無效的裝備項目。" }));
        return;
      }
      player.equippedItem = message.item;
      broadcastToMap({
        type: "equipmentChanged",
        playerId: player.id,
        equippedItem: player.equippedItem,
      }, player.mapId);
      return;
    }

    if (message.type === "chopTree" || message.type === "pickupWood") {
      const fail = (error) => socket.send(JSON.stringify({ type: "resourceError", error }));
      if (!player || player.mapId !== "blank" || player.health <= 0 || player.deadUntil > Date.now()) {
        fail("請在森林中且角色存活時操作。");
        return;
      }
      if (message.type === "chopTree") {
        const tree = trees.get(message.id);
        if (!tree || Math.hypot(player.x - tree.x, player.y - tree.y) > gameWorld.treeRange) {
          fail("請靠近樹木再砍伐。");
          return;
        }
        if (player.equippedItem !== "axe") {
          fail("無法砍樹，請裝備斧頭");
          return;
        }
        const now = Date.now();
        if (now - lastChopAt < 250) {
          fail("請稍候再揮斧。");
          return;
        }
        lastChopAt = now;
        tree.durability -= 1;
        let drop = null;
        if (tree.durability === 0) {
          tree.durability = 3;
          drop = { id: randomUUID(), x: tree.x, y: tree.y };
          woodDrops.set(drop.id, drop);
        }
        broadcastToMap({ type: "treeChopped", tree, drop, playerId: id }, "blank");
        return;
      }

      const drop = woodDrops.get(message.id);
      if (!drop || Math.hypot(player.x - drop.x, player.y - drop.y) > gameWorld.pickupRange) {
        fail("木頭不存在或距離太遠。");
        return;
      }
      const account = accounts[authenticatedName];
      const oldWood = account.wood;
      account.wood = (oldWood ?? 0) + 1;
      const temporaryFile = `${accountsFile}.${randomUUID()}.tmp`;
      try {
        fs.writeFileSync(temporaryFile, JSON.stringify(accounts, null, 2), { flag: "wx" });
        fs.renameSync(temporaryFile, accountsFile);
      } catch (error) {
        if (oldWood === undefined) delete account.wood;
        else account.wood = oldWood;
        console.error("Could not save wood inventory:", error);
        try { fs.unlinkSync(temporaryFile); } catch (cleanupError) {
          if (cleanupError.code !== "ENOENT") console.error("Could not remove temporary account file:", cleanupError);
        }
        fail("無法儲存木頭，請稍後重試。");
        return;
      }
      woodDrops.delete(drop.id);
      broadcastToMap({ type: "woodPickedUp", id: drop.id }, "blank");
      for (const client of world.sockets) {
        if (client.readyState === WebSocket.OPEN && world.clients.get(client.playerId)?.name === authenticatedName) {
          client.send(JSON.stringify({ type: "inventoryUpdate", wood: account.wood }));
        }
      }
      return;
    }

    if (message.type === "move" && player) {
      if (player.health <= 0 || player.deadUntil > Date.now()) return;
      const x = Number(message.x);
      const y = Number(message.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const position = gameWorld.move(player, { x, y }, player.mapId);
      player.x = position.x;
      player.y = position.y;
      if (Math.abs(x - player.x) > 0.01 || Math.abs(y - player.y) > 0.01) {
        socket.send(JSON.stringify({ type: "moveCorrection", x: player.x, y: player.y, mapId: player.mapId }));
      }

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

    if (message.type === "teleport") {
      if (!player) {
        socket.send(JSON.stringify({ type: "teleportError", error: "請先登入遊戲。" }));
        return;
      }
      if (player.health <= 0 || player.deadUntil > Date.now()) {
        socket.send(JSON.stringify({ type: "teleportError", error: "角色倒下時無法傳送，請等待復活。" }));
        return;
      }
      if (message.source !== "button" || !gameWorld.isNearPortal(player.x, player.y, player.mapId)) {
        socket.send(JSON.stringify({ type: "teleportError", error: "請先走到傳送入口再互動。" }));
        return;
      }

      player.mapId = player.mapId === "town" ? "blank" : "town";
      Object.assign(player, gameWorld.mapEntry(player.mapId));
      player.facing = { x: 0, y: player.mapId === "blank" ? 1 : -1 };
      broadcast({
        type: "playerTeleported",
        player,
        npcs: player.mapId === "town" ? [...world.npcs.values()].map(publicNpcState) : [],
      });
      if (player.mapId === "blank") {
        socket.send(JSON.stringify({ type: "forestState", trees: [...trees.values()], drops: [...woodDrops.values()] }));
      }
      return;
    }

    if (message.type === "fire" && player) {
      const now = Date.now();
      if (player.health <= 0 || player.deadUntil > now) return;
      if (player.equippedItem !== "gun") {
        socket.send(JSON.stringify({ type: "equipmentError", error: "請先裝備槍枝才能射擊。" }));
        return;
      }
      if (now - lastShotAt < SHOT_COOLDOWN_MS) return;
      lastShotAt = now;
      const { x, y } = player.facing;
      const wallDistance = gameWorld.wallDistance(player.x, player.y, x, y, SHOT_RANGE + 18, player.mapId);
      const muzzleDistance = Math.min(18, wallDistance ?? 18);
      const shot = {
        type: "shotFired",
        id,
        x: player.x + x * muzzleDistance,
        y: player.y + y * muzzleDistance,
        dx: x,
        dy: y,
        distance: wallDistance === null ? SHOT_RANGE : wallDistance - muzzleDistance,
        impact: wallDistance !== null,
      };
      broadcastToMap(shot, player.mapId);

      let target = null;
      let targetType = null;
      let nearestDistance = shot.distance;
      const candidates = [
        ...[...world.clients.values()]
          .filter((candidate) => candidate.id !== player.id && candidate.mapId === player.mapId)
          .map((candidate) => ({ candidate, type: "player", hitboxes: PLAYER_HITBOXES })),
        ...(player.mapId === "town" ? [...world.npcs.values()] : [])
          .map((candidate) => ({ candidate, type: "npc", hitboxes: NPC_HITBOXES })),
      ];
      for (const { candidate, type, hitboxes } of candidates) {
        if (candidate.health <= 0 || candidate.deadUntil > now) continue;
        for (const hitbox of hitboxes) {
          const offsetX = candidate.x + hitbox.offsetX - shot.x;
          const offsetY = candidate.y + hitbox.offsetY - shot.y;
          const distance = offsetX * x + offsetY * y;
          if (distance < 0 || distance > nearestDistance) continue;
          const perpendicularDistance = Math.abs(offsetX * y - offsetY * x);
          if (perpendicularDistance > hitbox.radius) continue;
          target = candidate;
          targetType = type;
          nearestDistance = distance;
        }
      }

      if (!target) return;

      target.health = Math.max(0, target.health - SHOT_DAMAGE);
      if (targetType === "npc") {
        if (target.health > 0) {
          broadcast({ type: "npcHealth", id: target.id, health: target.health });
          return;
        }

        target.deadUntil = now + NPC_RESPAWN_DELAY_MS;
        broadcast({
          type: "npcDied",
          id: target.id,
          name: target.name,
          killerName: player.name,
          respawnAt: target.deadUntil,
        });

        const respawnAt = target.deadUntil;
        setTimeout(() => {
          if (world.npcs.get(target.id) !== target || target.deadUntil !== respawnAt) return;
          Object.assign(target, createNpc(Number(target.id.slice(4)) - 1), {
            id: target.id,
            name: target.name,
          });
          broadcast({ type: "npcRespawned", npc: publicNpcState(target) });
        }, NPC_RESPAWN_DELAY_MS);
        return;
      }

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
        Object.assign(target, randomWalkablePosition(target.mapId, 100, WORLD_WIDTH - 100,
          gameWorld.minY + 20, gameWorld.maxYFor(target.mapId) - 20));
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

setInterval(() => {
  const now = Date.now();
  for (const npc of world.npcs.values()) {
    if (npc.health <= 0) continue;
    if (now >= npc.decisionAt) chooseNpcDirection(npc, now);
    if (npc.direction.x === 0 && npc.direction.y === 0) continue;

    const distance = npc.speed * NPC_UPDATE_INTERVAL_MS / 1000;
    Object.assign(npc, gameWorld.move(npc, {
      x: npc.x + npc.direction.x * distance, y: npc.y + npc.direction.y * distance,
    }));
    if (npc.direction.x !== 0 || npc.direction.y !== 0) npc.facing = npc.direction;
  }

  if (world.sockets.size > 0) {
    broadcastToMap({
      type: "npcState",
      npcs: [...world.npcs.values()].map(publicNpcState),
    }, "town");
  }
}, NPC_UPDATE_INTERVAL_MS);

const port = Number(process.env.PORT) || 3000;
server.listen(port, "0.0.0.0", () => {
  console.log(`Online move game running at http://localhost:${port}`);
});
