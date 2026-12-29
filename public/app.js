const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const status = document.getElementById("status");
const loginOverlay = document.getElementById("loginOverlay");
const authForm = document.getElementById("authForm");
const authName = document.getElementById("authName");
const authPassword = document.getElementById("authPassword");
const authError = document.getElementById("authError");
const registerTab = document.getElementById("registerTab");
const loginTab = document.getElementById("loginTab");
const authSubmit = document.getElementById("authSubmit");
const chatMessages = document.getElementById("chatMessages");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const chatSend = document.getElementById("chatSend");
const equipmentList = document.getElementById("equipmentList");
const inventoryList = document.getElementById("inventoryList");
const fireButton = document.getElementById("fireButton");
const teleportButton = document.getElementById("teleportButton");
const teleportError = document.getElementById("teleportError");
const forestButton = document.getElementById("forestButton");
const forestInfo = document.getElementById("forestInfo");
const killBoard = document.getElementById("killBoard");
const killFeed = document.getElementById("killFeed");
const healthValue = document.getElementById("healthValue");
const healthBar = document.getElementById("healthBar");
const deathOverlay = document.getElementById("deathOverlay");
const respawnCountdown = document.getElementById("respawnCountdown");

const players = new Map();
const npcs = new Map();
/** @type {{name: string, slot: string}[]} */
const equipment = [];
/** @type {{name: string, quantity: number}[]} */
const inventory = [];
const keys = new Set();
const shots = [];
let socket;
let selfId;
let authToken = sessionStorage.getItem("gameToken");
let authMode = "register";
let connected = false;
let lastFrameTime = performance.now();
let lastMoveSentTime = 0;
let teleportPending = false;
const MOVE_SPEED = 600;
const NETWORK_SEND_INTERVAL = 20;
const REMOTE_RENDER_DELAY = 100;
const SHOT_SPEED = 900;
const SHOT_LIFETIME = 700;
const MAX_HEALTH = 60;
const NPC_MAX_HEALTH = 40;
const movementKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d"]);
const WORLD_WIDTH = gameWorld.width;
const WORLD_HEIGHT = gameWorld.height;
const CAMERA_ZOOM = gameWorld.cameraZoom;
const forestMap = new Image();
let forestMapLoaded = false;
const southernForest = document.createElement("canvas");
southernForest.width = WORLD_WIDTH;
southernForest.height = WORLD_HEIGHT - gameWorld.originalHeight;
forestMap.addEventListener("load", () => {
  drawSouthernForest(southernForest.getContext("2d"));
  forestMapLoaded = true;
});
forestMap.addEventListener("error", () => {
  document.getElementById("mapError").hidden = false;
});
forestMap.src = "/forest-map.webp";

function drawSouthernForest(context) {
  const width = southernForest.width;
  const height = southernForest.height;
  const patches = [0, 1234].map((x) => {
    const tile = document.createElement("canvas");
    tile.width = 260;
    tile.height = 230;
    const tileContext = tile.getContext("2d");
    tileContext.drawImage(forestMap, x, 0, 110, 97, 0, 0, tile.width, tile.height);
    tileContext.globalCompositeOperation = "destination-in";
    const fade = tileContext.createRadialGradient(130, 115, 35, 130, 115, 130);
    fade.addColorStop(0, "rgba(0,0,0,1)");
    fade.addColorStop(0.65, "rgba(0,0,0,.95)");
    fade.addColorStop(1, "rgba(0,0,0,0)");
    tileContext.fillStyle = fade;
    tileContext.fillRect(0, 0, tile.width, tile.height);
    return tile;
  });
  context.fillStyle = "#4d713a";
  context.fillRect(0, 0, width, height);
  for (let row = -1; row * 145 < height; row++) {
    for (let column = -1; column * 150 < width; column++) {
      const tile = patches[((column + row * 3) % patches.length + patches.length) % patches.length];
      context.drawImage(tile, column * 150 + (row % 2) * 75, row * 145);
    }
  }

  context.lineCap = "round";
  for (const [width, color] of [[165, "#b99561"], [148, "#dfbb81"]]) {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(gameWorld.portal.x, -30);
    context.bezierCurveTo(1200, 170, 1410, 230, 1450, 430);
    context.bezierCurveTo(1490, 570, 1590, 730, 1510, height + 40);
    context.stroke();
  }
  const clearingY = gameWorld.forestClearing.y - gameWorld.originalHeight;
  context.beginPath();
  context.ellipse(gameWorld.forestClearing.x, clearingY, 170, 115, 0, 0, Math.PI * 2);
  context.fillStyle = "#b3c779";
  context.fill();
  context.strokeStyle = "#8ea75e";
  context.lineWidth = 6;
  context.stroke();
  for (let i = 0; i < 80; i++) {
    const angle = i * 2.4;
    const radius = 15 + (i * 43 % 90);
    const x = gameWorld.forestClearing.x + Math.cos(angle) * radius * 1.5;
    const y = clearingY + Math.sin(angle) * radius;
    context.fillStyle = i % 3 ? "#91ad68" : "#d9d59a";
    context.fillRect(x, y, 3, 2);
  }
  context.fillStyle = "#715033";
  context.fillRect(gameWorld.forestClearing.x - 4, clearingY - 5, 8, 48);
  context.fillStyle = "#b38451";
  context.fillRect(gameWorld.forestClearing.x - 28, clearingY - 18, 56, 27);
  context.strokeStyle = "#5b432f";
  context.lineWidth = 3;
  context.strokeRect(gameWorld.forestClearing.x - 28, clearingY - 18, 56, 27);
}

function recordPosition(player, x, y, time) {
  if (!player.snapshots) {
    player.snapshots = [{ x: player.x, y: player.y, time: time - REMOTE_RENDER_DELAY }];
  }
  player.snapshots.push({ x, y, time });
  if (player.snapshots.length > 10) player.snapshots.shift();
}

function connect() {
  socket = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}`);
  status.textContent = "連線中...";

  socket.addEventListener("open", () => {
    status.textContent = "已連線";
    connected = true;
    if (authToken) join();
  });

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "authError") {
      sessionStorage.removeItem("gameToken");
      authToken = null;
      loginOverlay.classList.remove("hidden");
      authError.textContent = message.error;
      return;
    }
    if (message.type === "joined") {
      selfId = message.id;
      teleportPending = false;
      teleportError.hidden = true;
      players.clear();
      npcs.clear();
      for (const player of message.players) {
        player.health ??= MAX_HEALTH;
        player.kills ??= 0;
        player.deadUntil ??= 0;
        player.facing ??= { x: 0, y: 1 };
        if (player.id !== selfId) {
          player.snapshots = [{ x: player.x, y: player.y, time: performance.now() - REMOTE_RENDER_DELAY }];
        }
        players.set(player.id, player);
      }
      for (const npc of message.npcs || []) {
        npc.snapshots = [{
          x: npc.x,
          y: npc.y,
          time: performance.now() - REMOTE_RENDER_DELAY,
        }];
        npcs.set(npc.id, npc);
      }
      updateHud();
      chatMessages.replaceChildren();
      for (const chatMessage of message.chatHistory || []) appendChatMessage(chatMessage);
      chatInput.disabled = false;
      chatSend.disabled = false;
      fireButton.disabled = false;
      status.textContent = `線上 ${players.size} 人`;
    } else if (message.type === "playerJoined") {
      message.player.snapshots = [{
        x: message.player.x,
        y: message.player.y,
        time: performance.now() - REMOTE_RENDER_DELAY,
      }];
      message.player.health ??= MAX_HEALTH;
      message.player.kills ??= 0;
      message.player.deadUntil ??= 0;
      players.set(message.player.id, message.player);
      updateHud();
      status.textContent = `線上 ${players.size} 人`;
    } else if (message.type === "playerMoved") {
      const player = players.get(message.id);
      if (player && message.id !== selfId) {
        recordPosition(player, message.x, message.y, performance.now());
        if (message.facing) player.facing = message.facing;
      }
    } else if (message.type === "moveCorrection") {
      const self = players.get(selfId);
      if (self && self.mapId === message.mapId) {
        self.x = message.x;
        self.y = message.y;
      }
    } else if (message.type === "playerLeft") {
      players.delete(message.id);
      updateHud();
      status.textContent = `線上 ${players.size} 人`;
    } else if (message.type === "playerTeleported") {
      const player = players.get(message.player.id);
      if (player) {
        Object.assign(player, message.player);
        player.snapshots = [];
      }
      if (message.player.id === selfId) {
        teleportPending = false;
        teleportError.hidden = true;
        keys.clear();
        shots.length = 0;
        npcs.clear();
        for (const npc of message.npcs) npcs.set(npc.id, npc);
      }
      updateHud();
    } else if (message.type === "teleportError") {
      teleportPending = false;
      teleportError.textContent = message.error;
      teleportError.hidden = false;
    } else if (message.type === "chatMessage") {
      appendChatMessage(message.message);
    } else if (message.type === "shotFired") {
      shots.push({ ...message, startedAt: performance.now() });
    } else if (message.type === "playerHealth") {
      const player = players.get(message.id);
      if (player) player.health = message.health;
      updateHud();
    } else if (message.type === "playerDied") {
      const victim = players.get(message.victimId);
      const killer = players.get(message.killerId);
      if (victim) {
        victim.health = 0;
        victim.deadUntil = message.respawnAt;
        victim.kills = 0;
      }
      if (killer) killer.kills = message.killerKills;
      addKillFeedMessage(`${message.killerName} 把 ${message.victimName} 擊倒了`);
      if (message.victimId === selfId) {
        keys.clear();
        fireButton.disabled = true;
        deathOverlay.classList.remove("hidden");
      }
      updateHud();
    } else if (message.type === "playerRespawned") {
      const player = players.get(message.player.id);
      if (player) {
        Object.assign(player, message.player);
        player.snapshots = [];
      }
      if (message.player.id === selfId) {
        deathOverlay.classList.add("hidden");
        fireButton.disabled = false;
      }
      updateHud();
    } else if (message.type === "npcState") {
      const time = performance.now();
      for (const npcState of message.npcs) {
        const npc = npcs.get(npcState.id);
        if (!npc) continue;
        recordPosition(npc, npcState.x, npcState.y, time);
        npc.facing = npcState.facing;
        npc.health = npcState.health;
        npc.deadUntil = npcState.deadUntil;
      }
    } else if (message.type === "npcHealth") {
      const npc = npcs.get(message.id);
      if (npc) npc.health = message.health;
    } else if (message.type === "npcDied") {
      const npc = npcs.get(message.id);
      if (npc) {
        npc.health = 0;
        npc.deadUntil = message.respawnAt;
      }
      addKillFeedMessage(`${message.killerName} 擊倒了 ${message.name}`);
    } else if (message.type === "npcRespawned") {
      const npc = npcs.get(message.npc.id);
      if (npc) {
        Object.assign(npc, message.npc);
        npc.snapshots = [{
          x: npc.x,
          y: npc.y,
          time: performance.now() - REMOTE_RENDER_DELAY,
        }];
      }
    }
  });

  socket.addEventListener("close", () => {
    selfId = null;
    connected = false;
    teleportPending = false;
    teleportButton.hidden = true;
    chatInput.disabled = true;
    chatSend.disabled = true;
    fireButton.disabled = true;
    status.textContent = "連線已中斷，正在重連...";
    setTimeout(connect, 1500);
  });
}

function updateHud() {
  const self = players.get(selfId);
  const health = Math.max(0, Math.min(MAX_HEALTH, self?.health ?? MAX_HEALTH));
  healthValue.textContent = `${health} / ${MAX_HEALTH}`;
  healthBar.style.width = `${(health / MAX_HEALTH) * 100}%`;
  healthBar.style.background = health <= 20 ? "#bd3d2c" : health <= 40 ? "#d29438" : "#80a64b";

  const ranking = [...players.values()]
    .sort((a, b) => b.kills - a.kills || a.name.localeCompare(b.name))
    .slice(0, 5);
  killBoard.replaceChildren();
  for (const [index, player] of ranking.entries()) {
    const row = document.createElement("li");
    row.classList.toggle("is-self", player.id === selfId);
    row.textContent = `${index + 1}. ${player.name} — ${player.kills} 擊殺`;
    killBoard.append(row);
  }
}

function addKillFeedMessage(text) {
  const entry = document.createElement("p");
  entry.textContent = text;
  killFeed.prepend(entry);
  while (killFeed.childElementCount > 3) {
    killFeed.lastElementChild.remove();
  }
  setTimeout(() => entry.remove(), 6000);
}

function appendChatMessage(message) {
  const entry = document.createElement("article");
  entry.className = "chat-message";

  const header = document.createElement("header");
  const name = document.createElement("strong");
  name.textContent = message.name;
  const time = document.createElement("time");
  time.dateTime = new Date(message.time).toISOString();
  time.textContent = new Date(message.time).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  header.append(name, time);

  const text = document.createElement("p");
  text.textContent = message.text;
  entry.append(header, text);
  chatMessages.append(entry);

  while (chatMessages.childElementCount > 50) {
    chatMessages.firstElementChild.remove();
  }
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function renderInfoLists() {
  equipmentList.replaceChildren();
  inventoryList.replaceChildren();

  for (const item of equipment) {
    const row = document.createElement("li");
    row.textContent = `${item.slot}：${item.name}`;
    equipmentList.append(row);
  }
  for (const item of inventory) {
    const row = document.createElement("li");
    row.textContent = `${item.name} × ${item.quantity}`;
    inventoryList.append(row);
  }
  for (const [list, emptyText] of [
    [equipmentList, "目前沒有裝備資料"],
    [inventoryList, "目前沒有物品"],
  ]) {
    if (list.childElementCount === 0) {
      const row = document.createElement("li");
      row.className = "empty-list";
      row.textContent = emptyText;
      list.append(row);
    }
  }
}

renderInfoLists();

function join() {
  if (socket?.readyState !== WebSocket.OPEN) return;
  if (!authToken) {
    loginOverlay.classList.remove("hidden");
    return;
  }
  socket.send(JSON.stringify({
    type: "join",
    token: authToken,
  }));
}

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = chatInput.value.trim();
  if (!text || !selfId || socket?.readyState !== WebSocket.OPEN) return;

  socket.send(JSON.stringify({ type: "chat", text }));
  chatInput.value = "";
  chatInput.focus();
});

window.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLElement &&
      (event.target.isContentEditable || event.target.matches("input, textarea, select") ||
       event.target.closest(".info-panel"))) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (!movementKeys.has(key)) return;
  if (key.startsWith("Arrow")) event.preventDefault();
  keys.add(key);
});

document.querySelector(".info-panel").addEventListener("focusin", () => keys.clear());

window.addEventListener("keyup", (event) => {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  keys.delete(key);
});

window.addEventListener("blur", () => keys.clear());

function fire() {
  const self = players.get(selfId);
  if (!selfId || teleportPending || self?.health <= 0 || self?.deadUntil > Date.now() || socket?.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: "fire" }));
}

canvas.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button === 0) {
    event.preventDefault();
    fire();
  }
});
fireButton.addEventListener("click", fire);

function requestTeleport() {
  const self = players.get(selfId);
  if (!self || teleportPending || self.health <= 0 || self.deadUntil > Date.now() ||
      socket?.readyState !== WebSocket.OPEN) return;
  keys.clear();
  teleportPending = true;
  teleportError.hidden = true;
  teleportButton.disabled = true;
  socket.send(JSON.stringify({ type: "move", x: self.x, y: self.y, facing: self.facing }));
  socket.send(JSON.stringify({ type: "teleport", source: "button" }));
}

teleportButton.addEventListener("click", requestTeleport);
forestButton.addEventListener("click", () => {
  forestInfo.hidden = !forestInfo.hidden;
  forestButton.setAttribute("aria-expanded", String(!forestInfo.hidden));
});

for (const button of document.querySelectorAll(".touch-controls [data-key]")) {
  const key = button.dataset.key;
  const release = () => keys.delete(key);
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    keys.add(key);
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("lostpointercapture", release);
}

function tick(now) {
  const elapsedSeconds = Math.min((now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;
  const self = players.get(selfId);
  if (self && !teleportPending && self.health > 0 && self.deadUntil <= Date.now()) {
    let dx = 0;
    let dy = 0;
    if (keys.has("ArrowLeft") || keys.has("a")) dx--;
    if (keys.has("ArrowRight") || keys.has("d")) dx++;
    if (keys.has("ArrowUp") || keys.has("w")) dy--;
    if (keys.has("ArrowDown") || keys.has("s")) dy++;
    if (dx || dy) {
      const scale = dx && dy ? Math.SQRT1_2 : 1;
      const distance = MOVE_SPEED * elapsedSeconds;
      const directionLength = Math.hypot(dx, dy);
      self.facing = { x: dx / directionLength, y: dy / directionLength };
      Object.assign(self, gameWorld.move(self, {
        x: self.x + dx * distance * scale, y: self.y + dy * distance * scale,
      }, self.mapId));
      if (now - lastMoveSentTime >= NETWORK_SEND_INTERVAL) {
        socket.send(JSON.stringify({ type: "move", x: self.x, y: self.y, facing: self.facing }));
        lastMoveSentTime = now;
      }
    }
  }

  const renderTime = now - REMOTE_RENDER_DELAY;
  const localPlayer = players.get(selfId);
  if (localPlayer?.deadUntil > Date.now()) {
    const seconds = Math.max(1, Math.ceil((localPlayer.deadUntil - Date.now()) / 1000));
    respawnCountdown.textContent = `${seconds} 秒後復活`;
  }
  for (const character of [...players.values(), ...npcs.values()]) {
    if (character.id === selfId || !character.snapshots?.length) continue;

    while (character.snapshots.length > 2 && character.snapshots[1].time <= renderTime) {
      character.snapshots.shift();
    }

    const [from, to] = character.snapshots;
    if (!to || to.time <= from.time || renderTime <= from.time) {
      character.x = from.x;
      character.y = from.y;
      continue;
    }

    const progress = Math.min(1, (renderTime - from.time) / (to.time - from.time));
    character.x = from.x + (to.x - from.x) * progress;
    character.y = from.y + (to.y - from.y) * progress;
  }
  draw();
  requestAnimationFrame(tick);
}

function draw() {
  const self = players.get(selfId);
  const viewWidth = gameWorld.viewWidth;
  const viewHeight = gameWorld.viewHeight;
  const camera = self ? gameWorld.cameraFor(self.x, self.y, self.mapId) : { x: 0, y: 0 };
  const cameraX = camera.x;
  const cameraY = camera.y;
  const portal = self?.mapId === "blank" ? gameWorld.returnPortal : gameWorld.portal;
  const visible = self && portal.x >= cameraX && portal.x <= cameraX + viewWidth &&
    portal.y >= cameraY && portal.y <= cameraY + viewHeight;
  teleportButton.hidden = !visible || self.health <= 0 || self.deadUntil > Date.now();
  teleportButton.disabled = teleportPending;
  teleportButton.textContent = self?.mapId === "blank" ? "返回小鎮" : "往南傳送 ↓";
  if (visible) {
    const board = canvas.parentElement.getBoundingClientRect();
    const bounds = canvas.getBoundingClientRect();
    teleportButton.style.left = `${bounds.left - board.left + canvas.clientLeft + (portal.x - cameraX) / viewWidth * canvas.clientWidth}px`;
    teleportButton.style.top = `${bounds.top - board.top + canvas.clientTop + (portal.y - cameraY) / viewHeight * canvas.clientHeight}px`;
  }
  const clearing = gameWorld.forestClearing;
  const nearClearing = self?.mapId === "town" && self.health > 0 && self.deadUntil <= Date.now() &&
    Math.hypot(self.x - clearing.x, self.y - clearing.y) <= 160;
  forestButton.hidden = !nearClearing;
  if (nearClearing) {
    const board = canvas.parentElement.getBoundingClientRect();
    const bounds = canvas.getBoundingClientRect();
    forestButton.style.left = `${bounds.left - board.left + canvas.clientLeft + (clearing.x - cameraX) / viewWidth * canvas.clientWidth}px`;
    forestButton.style.top = `${bounds.top - board.top + canvas.clientTop + (clearing.y - cameraY) / viewHeight * canvas.clientHeight}px`;
  } else {
    forestInfo.hidden = true;
    forestButton.setAttribute("aria-expanded", "false");
  }

  ctx.fillStyle = "#d7b778";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(CAMERA_ZOOM, CAMERA_ZOOM);
  ctx.translate(-cameraX, -cameraY);

  ctx.fillStyle = "#d7b778";
  ctx.fillRect(cameraX, cameraY, viewWidth, viewHeight);

  if (self?.mapId !== "blank" && forestMapLoaded) {
    ctx.drawImage(forestMap, 0, 0, WORLD_WIDTH, gameWorld.originalHeight);
    ctx.drawImage(southernForest, 0, gameWorld.originalHeight);
  }

  const renderTime = performance.now();
  for (let index = shots.length - 1; index >= 0; index--) {
    const shot = shots[index];
    const age = renderTime - shot.startedAt;
    const impactAt = shot.distance / SHOT_SPEED * 1000;
    if (age >= (shot.impact ? impactAt + 200 : Math.min(SHOT_LIFETIME, impactAt))) {
      shots.splice(index, 1);
      continue;
    }

    const distance = Math.min(shot.distance, SHOT_SPEED * age / 1000);
    const x = shot.x + shot.dx * distance;
    const y = shot.y + shot.dy * distance;
    if (shot.impact && age >= impactAt) {
      const size = 5 + 6 * (age - impactAt) / 200;
      ctx.strokeStyle = "#ffdc80";
      ctx.lineWidth = 2;
      for (let ray = 0; ray < 8; ray++) {
        const angle = ray * Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(angle) * 3, y + Math.sin(angle) * 3);
        ctx.lineTo(x + Math.cos(angle) * size, y + Math.sin(angle) * size);
        ctx.stroke();
      }
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(x - shot.dx * Math.min(distance, 12), y - shot.dy * Math.min(distance, 12));
    ctx.lineTo(x, y);
    ctx.strokeStyle = "#ffcf63";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.stroke();
  }

  const leader = [...players.values()]
    .filter((player) => player.kills > 0)
    .sort((a, b) => b.kills - a.kills || a.name.localeCompare(b.name))[0];

  const visiblePlayers = [...players.values()].filter((player) => player.mapId === self?.mapId);
  const visibleNpcs = self?.mapId === "blank" ? [] : [...npcs.values()];
  for (const player of [...visiblePlayers, ...visibleNpcs]) {
    const x = player.x;
    const y = player.y;
    const isNpc = npcs.has(player.id);
    const isDead = player.deadUntil > Date.now();
    const maxHealth = isNpc ? NPC_MAX_HEALTH : MAX_HEALTH;
    const outline = "#493827";
    const skin = "#d9b18a";
    ctx.save();
    ctx.globalAlpha = isDead ? 0.4 : 1;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.beginPath();
    ctx.ellipse(x, y + 27, 12, 4, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(57, 37, 22, 0.2)";
    ctx.fill();

    ctx.strokeStyle = outline;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - 4, y + 12);
    ctx.lineTo(x - 7, y + 24);
    ctx.lineTo(x - 11, y + 24);
    ctx.moveTo(x + 4, y + 12);
    ctx.lineTo(x + 7, y + 24);
    ctx.lineTo(x + 11, y + 24);
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(x - 9, y - 7, 18, 21, 4);
    ctx.fillStyle = player.color;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = outline;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x - 8, y - 3);
    ctx.lineTo(x - 13, y + 8);
    ctx.moveTo(x + 8, y - 3);
    ctx.lineTo(x + 13, y + 8);
    ctx.strokeStyle = outline;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    if (!isNpc) {
      const facing = player.facing || { x: 0, y: 1 };
      ctx.save();
      ctx.translate(x + facing.x * 5, y + facing.y * 1);
      ctx.rotate(Math.atan2(facing.y, facing.x));
      ctx.fillStyle = "#443225";
      ctx.fillRect(-2, -4, 17, 7);
      ctx.fillStyle = "#24211e";
      ctx.fillRect(12, -3, 12, 4);
      ctx.fillStyle = "#745039";
      ctx.beginPath();
      ctx.moveTo(2, 2);
      ctx.lineTo(8, 2);
      ctx.lineTo(6, 10);
      ctx.lineTo(1, 8);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#2f261f";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    ctx.beginPath();
    ctx.ellipse(x, y - 17, 9, 12, 0, 0, Math.PI * 2);
    ctx.fillStyle = skin;
    ctx.fill();
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(x, y - 28, 15, 3, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#5b3924";
    ctx.fill();
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 8, y - 28);
    ctx.lineTo(x - 7, y - 37);
    ctx.quadraticCurveTo(x, y - 41, x + 7, y - 37);
    ctx.lineTo(x + 8, y - 28);
    ctx.closePath();
    ctx.fillStyle = "#5b3924";
    ctx.fill();
    ctx.strokeStyle = outline;
    ctx.stroke();

    if (leader?.id === player.id) {
      ctx.fillStyle = "#f4c84f";
      ctx.strokeStyle = "#704617";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x - 9, y - 54);
      ctx.lineTo(x - 8, y - 64);
      ctx.lineTo(x - 3, y - 59);
      ctx.lineTo(x, y - 66);
      ctx.lineTo(x + 4, y - 59);
      ctx.lineTo(x + 9, y - 64);
      ctx.lineTo(x + 10, y - 54);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    if (player.id === selfId) {
      ctx.beginPath();
      ctx.ellipse(x, y + 29, 15, 4, 0, 0, Math.PI * 2);
      ctx.strokeStyle = "#f4e3ba";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.fillStyle = "#3e2a1d";
    ctx.font = "bold 13px Georgia";
    ctx.textAlign = "center";
    ctx.fillText(player.name, x, y - 47);

    if (isDead) {
      ctx.fillStyle = "#4d3021";
      ctx.font = "bold 11px system-ui";
      ctx.fillText("倒下", x, y + 42);
    } else {
      const barWidth = 28;
      const barY = y + 34;
      ctx.fillStyle = "rgba(45, 28, 18, 0.85)";
      ctx.fillRect(x - barWidth / 2, barY, barWidth, 4);
      const healthRatio = player.health / maxHealth;
      ctx.fillStyle = healthRatio <= 1 / 3 ? "#bd3d2c" : healthRatio <= 2 / 3 ? "#d29438" : "#80a64b";
      ctx.fillRect(x - barWidth / 2, barY, barWidth * healthRatio, 4);
    }
    ctx.restore();
  }

  ctx.restore();
}

registerTab.addEventListener("click", () => {
  authMode = "register";
  registerTab.classList.add("active");
  loginTab.classList.remove("active");
  authSubmit.textContent = "註冊並開始";
  authPassword.autocomplete = "new-password";
  authError.textContent = "";
});

loginTab.addEventListener("click", () => {
  authMode = "login";
  loginTab.classList.add("active");
  registerTab.classList.remove("active");
  authSubmit.textContent = "登入並開始";
  authPassword.autocomplete = "current-password";
  authError.textContent = "";
});

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  authSubmit.disabled = true;
  authError.textContent = "";
  try {
    const response = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: authMode,
        name: authName.value,
        password: authPassword.value,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "登入失敗");
    authToken = result.token;
    sessionStorage.setItem("gameToken", authToken);
    localStorage.setItem("gameName", result.name);
    authPassword.value = "";
    loginOverlay.classList.add("hidden");
    if (connected) join();
  } catch (error) {
    authError.textContent = error.message;
  } finally {
    authSubmit.disabled = false;
  }
});

const savedName = localStorage.getItem("gameName");
if (savedName) {
  authName.value = savedName;
  authMode = "login";
  loginTab.classList.add("active");
  registerTab.classList.remove("active");
  authSubmit.textContent = "登入並開始";
  authPassword.autocomplete = "current-password";
}
connect();
tick();
