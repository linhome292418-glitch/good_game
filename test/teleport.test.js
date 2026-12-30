const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const WebSocket = require("ws");
const gameWorld = require("../public/world.js");

async function availablePort() {
  const listener = net.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

async function client(port, name, action = "register") {
  const response = await fetch(`http://127.0.0.1:${port}/api/auth`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, name, password: "test-password" }),
  });

  assert.equal(response.status, 200);
  const { token } = await response.json();
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  const messages = [];
  socket.on("message", (data) => messages.push(JSON.parse(data)));
  await once(socket, "open");
  const send = (message) => socket.send(JSON.stringify(message));
  const next = async (type, predicate = () => true, timeout = 2000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const index = messages.findIndex((message) => message.type === type && predicate(message));
      if (index !== -1) return messages.splice(index, 1)[0];
      await delay(10);
    }
    throw new Error(`Timed out waiting for ${type}`);
  };
  send({ type: "join", token });
  const joined = await next("joined");
  return { socket, send, next, joined, messages };
}

test("teleport validates position and life, isolates combat, and returns to town", async (t) => {
  const root = path.resolve(__dirname, "..");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "western-teleport-"));
  fs.mkdirSync(path.join(dir, "public"));
  fs.copyFileSync(path.join(root, "server.js"), path.join(dir, "server.js"));
  fs.copyFileSync(path.join(root, "public/world.js"), path.join(dir, "public/world.js"));
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"), "dir");
  const port = await availablePort();
  const server = spawn(process.execPath, [path.join(dir, "server.js")], {
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    if (server.exitCode === null && server.signalCode === null) {
      server.kill("SIGTERM");
      await once(server, "exit");
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => { throw new Error("Test server exited before starting"); }),
  ]);
  const a = await client(port, "test_alice");
  sockets.push(a.socket);
  const b = await client(port, "test_bob");
  sockets.push(b.socket);
  assert.equal(a.joined.players[0].mapId, "town");
  assert.equal(a.joined.npcs.length, 8);
  assert.ok(a.joined.npcs.every((npc) => npc.health === 40 &&
    npc.y >= gameWorld.minY && npc.y <= gameWorld.maxY &&
    gameWorld.isWalkable(npc.x, npc.y)));

  const move = async (c, x, y, facing = { x: 0, y: 1 }) => {
    c.send({ type: "move", x, y, facing });
    return c.next("playerMoved", (m) => m.id === c.joined.id);
  };
  const wall = gameWorld.buildings[1];
  const wallY = (wall.top + wall.bottom) / 2;
  for (const [c, x] of [[a, wall.left - 31], [b, wall.right + 31]]) {
    await move(c, c.joined.players.find((p) => p.id === c.joined.id).x, 715);
    await move(c, x, 715);
    await move(c, x, wallY, { x: 1, y: 0 });
  }
  a.send({ type: "fire" });
  const blockedShot = await a.next("shotFired");
  assert.equal(blockedShot.impact, true);
  assert.ok(blockedShot.distance < wall.right - wall.left);
  await delay(150);
  assert.equal(b.messages.some((m) => m.type === "playerHealth" && m.id === b.joined.id), false);
  await move(a, wall.right + 100, wallY);
  const correction = await a.next("moveCorrection");
  assert.equal(correction.x, wall.left - gameWorld.characterRadius);
  await move(a, correction.x, 715);
  await move(a, gameWorld.plaza.x, 715);
  await move(b, wall.right + 31, 715);
  await move(b, gameWorld.plaza.x, 715);

  await move(a, gameWorld.width + 100, 715);
  const boundary = await move(a, gameWorld.width - gameWorld.minX, gameWorld.height + 100);
  assert.equal(boundary.x, gameWorld.width - gameWorld.minX);
  assert.equal(boundary.y, gameWorld.maxY);
  await move(a, gameWorld.portal.x, gameWorld.maxY);
  await move(a, gameWorld.portal.x, 715);

  a.send({ type: "teleport" });
  await a.next("teleportError");
  a.send({ type: "teleport", source: "button" });
  await a.next("teleportError");
  a.send({ type: "move", x: gameWorld.portal.x - 50, y: gameWorld.portal.y, facing: { x: 0, y: 1 } });
  a.send({ type: "teleport", source: "walk" });
  await a.next("teleportError");
  a.send({ type: "move", x: gameWorld.portal.x, y: gameWorld.portal.y, facing: { x: 0, y: 1 } });
  a.send({ type: "teleport", source: "walk" });
  await a.next("teleportError");
  await delay(150);
  assert.equal(a.messages.some((m) => m.type === "playerTeleported"), false);
  a.send({ type: "teleport", source: "button" });
  const entered = await a.next("playerTeleported", (m) => m.player.id === a.joined.id);
  assert.equal(entered.player.mapId, "blank");
  assert.deepEqual({ x: entered.player.x, y: entered.player.y }, gameWorld.mapEntry("blank"));
  assert.deepEqual(entered.player.facing, { x: 0, y: 1 });
  assert.deepEqual(entered.npcs, []);
  await b.next("playerTeleported", (m) => m.player.id === a.joined.id);
  a.messages.length = 0;
  const forest = await move(a, gameWorld.forestClearing.x, gameWorld.forestClearing.y);
  assert.equal(forest.x, gameWorld.forestClearing.x);
  assert.equal(forest.y, gameWorld.forestClearing.y);
  a.send({ type: "teleport", source: "button" });
  await a.next("teleportError");
  await move(a, gameWorld.width / 2, gameWorld.originalHeight / 2);

  a.messages.length = 0;
  b.send({ type: "move", x: gameWorld.width / 2 - 100, y: gameWorld.originalHeight / 2, facing: { x: 1, y: 0 } });
  b.send({ type: "fire" });
  await b.next("shotFired");
  b.send({ type: "chat", text: "hello across maps" });
  await a.next("chatMessage", (m) => m.message.text === "hello across maps");
  await delay(200);
  assert.equal(a.messages.some((m) => m.type === "shotFired" || m.type === "npcState" ||
    (m.type === "playerHealth" && m.id === a.joined.id)), false);

  b.send({ type: "move", x: gameWorld.portal.x, y: gameWorld.portal.y - 100, facing: { x: 0, y: 1 } });
  b.send({ type: "teleport", source: "button" });
  await b.next("playerTeleported", (m) => m.player.id === b.joined.id);
  b.send({ type: "move", x: gameWorld.width / 2 - 100, y: gameWorld.originalHeight / 2, facing: { x: 1, y: 0 } });
  await delay(300);
  for (const health of [40, 20]) {
    b.send({ type: "fire" });
    const hit = await a.next("playerHealth", (m) => m.id === a.joined.id);
    assert.equal(hit.health, health);
    await delay(260);
  }
  b.send({ type: "fire" });
  await a.next("playerDied", (m) => m.victimId === a.joined.id);
  a.send({ type: "teleport", source: "button" });
  await a.next("teleportError");
  const respawn = await a.next("playerRespawned", (m) => m.player.id === a.joined.id, 4000);
  assert.equal(respawn.player.mapId, "blank");
  await move(a, gameWorld.returnPortal.x, gameWorld.returnPortal.y);
  a.send({ type: "teleport", source: "button" });
  const returned = await a.next("playerTeleported", (m) => m.player.id === a.joined.id);
  assert.equal(returned.player.mapId, "town");
  assert.equal(returned.player.health, 60);
  assert.deepEqual({ x: returned.player.x, y: returned.player.y }, gameWorld.mapEntry("town"));
  assert.deepEqual(returned.player.facing, { x: 0, y: -1 });
  assert.equal(returned.npcs.length, 8);
});

test("forest resources are shared, validated, collected once, and saved across restart", async (t) => {
  const root = path.resolve(__dirname, "..");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "western-resources-"));
  fs.mkdirSync(path.join(dir, "public"));
  fs.copyFileSync(path.join(root, "server.js"), path.join(dir, "server.js"));
  fs.copyFileSync(path.join(root, "public/world.js"), path.join(dir, "public/world.js"));
  fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"), "dir");
  const port = await availablePort();
  let server;
  const sockets = [];
  const start = async () => {
    server = spawn(process.execPath, [path.join(dir, "server.js")], {
      env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"],
    });
    await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(() => { throw new Error("Test server exited before starting"); }),
    ]);
  };
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    if (server.exitCode === null && server.signalCode === null) {
      server.kill("SIGTERM");
      await once(server, "exit");
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await start();
  const a = await client(port, "wood_alice");
  const b = await client(port, "wood_bob");
  const secondSession = await client(port, "wood_alice", "login");
  sockets.push(a.socket, b.socket, secondSession.socket);
  assert.equal(a.joined.wood, 0);
  const enter = async (c) => {
    c.send({ type: "move", x: gameWorld.portal.x, y: gameWorld.portal.y });
    c.send({ type: "teleport", source: "button" });
    await c.next("playerTeleported", (m) => m.player.id === c.joined.id);
    return c.next("forestState");
  };
  const initial = await enter(a);
  assert.equal(initial.trees.length, gameWorld.forestTrees.length);
  const tree = gameWorld.forestTrees.find((item) => item.id === "tree-19");
  a.send({ type: "chopTree", id: tree.id });
  await a.next("resourceError");
  a.send({ type: "move", x: tree.x, y: tree.y });
  a.send({ type: "chopTree", id: tree.id });
  assert.match((await a.next("resourceError")).error, /裝備斧頭/);
  a.send({ type: "equipItem", item: "axe" });
  await a.next("equipmentChanged", (m) => m.playerId === a.joined.id && m.equippedItem === "axe");
  a.send({ type: "fire" });
  assert.match((await a.next("equipmentError")).error, /裝備槍枝/);
  assert.equal(a.messages.some((m) => m.type === "shotFired" && m.id === a.joined.id), false);
  a.send({ type: "equipItem", item: "gun" });
  await a.next("equipmentChanged", (m) => m.playerId === a.joined.id && m.equippedItem === "gun");
  a.send({ type: "fire" });
  await a.next("shotFired", (m) => m.id === a.joined.id);
  await delay(260);
  a.send({ type: "equipItem", item: "axe" });
  await a.next("equipmentChanged", (m) => m.playerId === a.joined.id && m.equippedItem === "axe");
  a.send({ type: "chopTree", id: tree.id });
  assert.equal((await a.next("treeChopped")).tree.durability, 2);
  const snapshot = await enter(b);
  assert.equal(snapshot.trees.find((item) => item.id === tree.id).durability, 2);
  await delay(260);
  a.send({ type: "chopTree", id: tree.id });
  assert.equal((await b.next("treeChopped")).tree.durability, 1);
  await delay(260);
  a.send({ type: "chopTree", id: tree.id });
  const finished = await b.next("treeChopped", (m) => m.drop);
  assert.equal(finished.tree.durability, 3);
  b.send({ type: "pickupWood", id: finished.drop.id });
  await b.next("resourceError");
  const accounts = path.join(dir, "accounts.json");
  fs.renameSync(accounts, `${accounts}.backup`);
  fs.mkdirSync(accounts);
  a.send({ type: "pickupWood", id: finished.drop.id });
  assert.match((await a.next("resourceError")).error, /無法儲存/);
  assert.equal(a.messages.some((m) => m.type === "woodPickedUp"), false);
  fs.rmdirSync(accounts);
  fs.renameSync(`${accounts}.backup`, accounts);
  a.send({ type: "pickupWood", id: finished.drop.id });
  assert.equal((await a.next("inventoryUpdate")).wood, 1);
  assert.equal((await secondSession.next("inventoryUpdate")).wood, 1);
  await b.next("woodPickedUp");
  b.send({ type: "move", x: tree.x, y: tree.y });
  b.send({ type: "pickupWood", id: finished.drop.id });
  await b.next("resourceError");
  for (const socket of sockets) socket.terminate();
  server.kill("SIGTERM");
  await once(server, "exit");
  await start();
  const restored = await client(port, "wood_alice", "login");
  sockets.push(restored.socket);
  assert.equal(restored.joined.wood, 1);
});
