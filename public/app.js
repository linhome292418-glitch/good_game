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
const PLAZA_CENTER_X = WORLD_WIDTH / 2;
const PLAZA_CENTER_Y = 395;
const TOWN_LAYOUT_SCALE = 0.4;
const TOWN_LAYOUT_OFFSET_X = (WORLD_WIDTH - 1200) / 2;
const cacti = [];
for (let x = 20; x < WORLD_WIDTH; x += 74) {
  cacti.push({ x, y: WORLD_HEIGHT - 8 - (x % 19) });
  if (x < 180) {
    for (let y = 35; y < 200; y += 58) {
      if ((x + y) % 3 !== 0) cacti.push({ x, y: y + (x % 17) });
    }
  }
}
for (let y = 30; y < WORLD_HEIGHT; y += 82) {
  cacti.push({ x: 24 + (y % 21), y });
  cacti.push({ x: WORLD_WIDTH - 24 - (y % 21), y });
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
      self.x = Math.max(gameWorld.minX, Math.min(WORLD_WIDTH - gameWorld.minX, self.x + dx * distance * scale));
      self.y = Math.max(gameWorld.minY, Math.min(gameWorld.maxY, self.y + dy * distance * scale));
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

function drawBuilding(x, y, width, height, label, style) {
  const scale = Math.min(width / 200, height / 100);
  const wall = style.wall;
  const outline = "#422a1b";
  const top = y + 8 * scale;
  const bottom = y + height - 17 * scale;
  const left = x + 10 * scale;
  const right = x + width - 10 * scale;
  const peak = style.front === "gable";

  ctx.fillStyle = "rgba(57, 37, 22, 0.22)";
  ctx.fillRect(x + 7 * scale, y + height - 5 * scale, width, 9 * scale);
  ctx.fillStyle = style.roof;
  ctx.fillRect(x + 18 * scale, y + 26 * scale, width - 36 * scale, height - 32 * scale);
  for (let roofLine = y + 32 * scale; roofLine < y + height - 12 * scale; roofLine += 10 * scale) {
    ctx.fillStyle = style.roofTrim;
    ctx.fillRect(x + 21 * scale, roofLine, width - 42 * scale, 1.5 * scale);
  }

  ctx.beginPath();
  ctx.moveTo(left, bottom);
  if (peak) {
    ctx.lineTo(left, y + 27 * scale);
    ctx.lineTo(x + width / 2, top);
    ctx.lineTo(right, y + 27 * scale);
  } else if (style.front === "curved") {
    ctx.lineTo(left, y + 25 * scale);
    ctx.quadraticCurveTo(x + width / 2, y - 2 * scale, right, y + 25 * scale);
  } else {
    ctx.lineTo(left, y + 27 * scale);
    ctx.lineTo(x + 36 * scale, y + 27 * scale);
    ctx.lineTo(x + 36 * scale, top);
    ctx.lineTo(x + width - 36 * scale, top);
    ctx.lineTo(x + width - 36 * scale, y + 27 * scale);
    ctx.lineTo(right, y + 27 * scale);
  }
  ctx.lineTo(right, bottom);
  ctx.closePath();
  ctx.fillStyle = wall;
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.8 * scale;
  ctx.stroke();

  ctx.strokeStyle = style.plank;
  ctx.lineWidth = 1 * scale;
  for (let plankX = left + 6 * scale; plankX < right; plankX += 14 * scale) {
    ctx.beginPath();
    ctx.moveTo(plankX, y + 31 * scale);
    ctx.lineTo(plankX, bottom - 2 * scale);
    ctx.stroke();
  }

  const signX = x + width * 0.23;
  const signWidth = width * 0.54;
  ctx.fillStyle = style.sign;
  ctx.fillRect(signX, y + 34 * scale, signWidth, 15 * scale);
  ctx.strokeStyle = style.trim;
  ctx.lineWidth = 1.4 * scale;
  ctx.strokeRect(signX + 2 * scale, y + 36 * scale, signWidth - 4 * scale, 11 * scale);
  ctx.fillStyle = style.signText;
  ctx.font = `bold ${Math.max(8, 10 * scale)}px Georgia`;
  ctx.textAlign = "center";
  ctx.fillText(label, x + width / 2, y + 45 * scale, signWidth - 8 * scale);

  const windowY = y + 53 * scale;
  const windowWidth = width * 0.18;
  const windowHeight = 21 * scale;
  for (const windowX of [x + width * 0.12, x + width * 0.70]) {
    ctx.fillStyle = outline;
    ctx.fillRect(windowX, windowY, windowWidth, windowHeight);
    ctx.fillStyle = style.glass;
    ctx.fillRect(windowX + 3 * scale, windowY + 3 * scale, windowWidth - 6 * scale, windowHeight - 6 * scale);
    ctx.strokeStyle = style.trim;
    ctx.lineWidth = 1.5 * scale;
    ctx.beginPath();
    ctx.moveTo(windowX + windowWidth / 2, windowY + 3 * scale);
    ctx.lineTo(windowX + windowWidth / 2, windowY + windowHeight - 3 * scale);
    ctx.moveTo(windowX + 3 * scale, windowY + windowHeight / 2);
    ctx.lineTo(windowX + windowWidth - 3 * scale, windowY + windowHeight / 2);
    if (style.bars) {
      ctx.moveTo(windowX + windowWidth * 0.3, windowY + 2 * scale);
      ctx.lineTo(windowX + windowWidth * 0.3, windowY + windowHeight - 2 * scale);
      ctx.moveTo(windowX + windowWidth * 0.7, windowY + 2 * scale);
      ctx.lineTo(windowX + windowWidth * 0.7, windowY + windowHeight - 2 * scale);
    }
    ctx.stroke();
  }

  const doorX = x + width / 2 - 11 * scale;
  ctx.fillStyle = style.door;
  ctx.fillRect(doorX, y + 52 * scale, 22 * scale, 30 * scale);
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.5 * scale;
  ctx.strokeRect(doorX, y + 52 * scale, 22 * scale, 30 * scale);
  ctx.fillStyle = style.trim;
  ctx.beginPath();
  ctx.arc(doorX + 17 * scale, y + 68 * scale, 1.3 * scale, 0, Math.PI * 2);
  ctx.fill();

  if (style.awning) {
    ctx.fillStyle = style.awning;
    ctx.fillRect(x + 9 * scale, y + height - 23 * scale, width - 18 * scale, 5 * scale);
    ctx.fillStyle = style.trim;
    for (let stripe = x + 12 * scale; stripe < x + width - 12 * scale; stripe += 18 * scale) {
      ctx.fillRect(stripe, y + height - 23 * scale, 7 * scale, 5 * scale);
    }
  }

  ctx.fillStyle = "#644127";
  ctx.fillRect(x + 7 * scale, y + height - 18 * scale, width - 14 * scale, 5 * scale);
  ctx.fillRect(x + 15 * scale, y + height - 12 * scale, width - 30 * scale, 4 * scale);
  if (style.columns) {
    for (const postX of [x + 17 * scale, x + width - 21 * scale]) {
      ctx.fillStyle = style.trim;
      ctx.fillRect(postX, y + 77 * scale, 4 * scale, Math.max(5 * scale, height - 92 * scale));
    }
  }

  if (style.hangingSign) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.moveTo(x + width - 20 * scale, y + 28 * scale);
    ctx.lineTo(x + width + 4 * scale, y + 28 * scale);
    ctx.lineTo(x + width + 4 * scale, y + 43 * scale);
    ctx.stroke();
    ctx.fillStyle = style.sign;
    ctx.fillRect(x + width - 1 * scale, y + 39 * scale, 12 * scale, 14 * scale);
  }
}

function drawTownBuilding(x, y, width, height, label, style) {
  drawBuilding(
    x * TOWN_LAYOUT_SCALE + TOWN_LAYOUT_OFFSET_X,
    y * TOWN_LAYOUT_SCALE,
    width,
    height,
    label,
    style,
  );
}

function drawCactus(x, y) {
  ctx.strokeStyle = "#6f873f";
  ctx.fillStyle = "#6f873f";
  ctx.lineCap = "round";
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 70);
  ctx.moveTo(x, y - 45);
  ctx.lineTo(x - 20, y - 55);
  ctx.moveTo(x - 20, y - 55);
  ctx.lineTo(x - 20, y - 68);
  ctx.moveTo(x, y - 38);
  ctx.lineTo(x + 18, y - 48);
  ctx.moveTo(x + 18, y - 48);
  ctx.lineTo(x + 18, y - 61);
  ctx.stroke();
}

function draw() {
  const self = players.get(selfId);
  const viewWidth = gameWorld.viewWidth;
  const viewHeight = gameWorld.viewHeight;
  const camera = self ? gameWorld.cameraFor(self.x, self.y) : { x: 0, y: 0 };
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

  ctx.fillStyle = "#d7b778";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(CAMERA_ZOOM, CAMERA_ZOOM);
  ctx.translate(-cameraX, -cameraY);

  ctx.fillStyle = "#d7b778";
  ctx.fillRect(cameraX, cameraY, viewWidth, viewHeight);

  if (self?.mapId !== "blank") {
  const firstTextureX = Math.floor(cameraX / 83) * 83;
  const firstTextureY = Math.floor(cameraY / 71) * 71;
  ctx.fillStyle = "rgba(119, 82, 43, 0.14)";
  for (let x = firstTextureX; x < cameraX + viewWidth; x += 83) {
    for (let y = firstTextureY; y < cameraY + viewHeight; y += 71) {
      ctx.fillRect(x + ((x + y) % 29), y + ((x * 3 + y) % 19), 3, 2);
    }
  }

  ctx.fillStyle = "#a97845";
  ctx.fillRect(0, PLAZA_CENTER_Y - 55, WORLD_WIDTH, 110);
  ctx.fillRect(PLAZA_CENTER_X - 56, 0, 112, WORLD_HEIGHT);
  ctx.fillStyle = "#e3bd7f";
  ctx.fillRect(0, PLAZA_CENTER_Y - 48, WORLD_WIDTH, 96);
  ctx.fillRect(PLAZA_CENTER_X - 49, 0, 98, WORLD_HEIGHT);
  ctx.fillStyle = "rgba(128, 83, 43, 0.25)";
  ctx.fillRect(0, PLAZA_CENTER_Y - 27, WORLD_WIDTH, 3);
  ctx.fillRect(0, PLAZA_CENTER_Y + 24, WORLD_WIDTH, 3);
  ctx.fillRect(PLAZA_CENTER_X - 27, 0, 3, WORLD_HEIGHT);
  ctx.fillRect(PLAZA_CENTER_X + 24, 0, 3, WORLD_HEIGHT);

  drawTownBuilding(425, 375, 150, 120, "SALOON", {
    wall: "#a65a3c", roof: "#493021", roofTrim: "#745136", plank: "#75442f",
    sign: "#512c21", trim: "#e0b96f", signText: "#f6e2ae", glass: "#ad9065",
    door: "#54331f", front: "stepped", awning: "#a74932", columns: true, hangingSign: true,
  });
  drawTownBuilding(1700, 375, 150, 120, "GENERAL STORE", {
    wall: "#c18b50", roof: "#514131", roofTrim: "#7d613d", plank: "#88613c",
    sign: "#3e5a43", trim: "#e0c17f", signText: "#fff0c8", glass: "#b5c99e",
    door: "#634225", front: "gable", awning: "#648252",
  });
  drawTownBuilding(300, 1050, 155, 120, "BANK", {
    wall: "#c5b28a", roof: "#665a4b", roofTrim: "#948568", plank: "#968461",
    sign: "#62523a", trim: "#e1cc91", signText: "#fff1ca", glass: "#d2bd86",
    door: "#4c3929", front: "stepped", columns: true,
  });
  drawTownBuilding(1950, 1050, 145, 120, "SHERIFF", {
    wall: "#aeb8aa", roof: "#475760", roofTrim: "#718188", plank: "#77877e",
    sign: "#394b55", trim: "#e8c775", signText: "#fff0c8", glass: "#c8c69e",
    door: "#394851", front: "gable", bars: true,
  });
  drawTownBuilding(225, 725, 165, 120, "HOTEL", {
    wall: "#8b4e43", roof: "#49302b", roofTrim: "#795044", plank: "#71453b",
    sign: "#53312c", trim: "#e5bd79", signText: "#fff0c8", glass: "#c39a68",
    door: "#503026", front: "curved", awning: "#b86450", columns: true, hangingSign: true,
  });

  ctx.save();
  ctx.fillStyle = "#765238";
  ctx.beginPath();
  ctx.arc(PLAZA_CENTER_X, PLAZA_CENTER_Y, 118, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#c5a77a";
  ctx.beginPath();
  ctx.arc(PLAZA_CENTER_X, PLAZA_CENTER_Y, 110, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ead19a";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(PLAZA_CENTER_X, PLAZA_CENTER_Y, 106, 0, Math.PI * 2);
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.arc(PLAZA_CENTER_X, PLAZA_CENTER_Y, 104, 0, Math.PI * 2);
  ctx.clip();
  const pavingColors = ["#c5a77a", "#c9ad84", "#bea078"];
  for (let row = 0, y = 290; y < 510; row += 1, y += 18) {
    const offset = row % 2 === 0 ? 0 : 16;
    for (let column = -1, x = PLAZA_CENTER_X - 110 + offset; x < PLAZA_CENTER_X + 120; column += 1, x += 32) {
      ctx.fillStyle = pavingColors[(row + column * 2 + pavingColors.length * 4) % pavingColors.length];
      ctx.fillRect(x, y, 31, 17);
    }
  }
  ctx.strokeStyle = "rgba(91, 63, 39, 0.32)";
  ctx.lineWidth = 1;
  for (let y = 290; y < 510; y += 18) {
    ctx.beginPath();
    ctx.moveTo(PLAZA_CENTER_X - 120, y);
    ctx.lineTo(PLAZA_CENTER_X + 120, y);
    ctx.stroke();
  }
  for (let row = 0, y = 290; y < 510; row += 1, y += 18) {
    const offset = row % 2 === 0 ? 0 : 16;
    for (let x = PLAZA_CENTER_X - 110 + offset; x < PLAZA_CENTER_X + 120; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 18);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.fillStyle = "#72563a";
  ctx.font = "bold 13px Georgia";
  ctx.textAlign = "center";
  ctx.fillText("CENTRAL PLAZA", PLAZA_CENTER_X, 317);

  for (const fence of [
    { x: PLAZA_CENTER_X - 62, y: 337 },
    { x: PLAZA_CENTER_X + 42, y: 337 },
    { x: PLAZA_CENTER_X - 62, y: 453 },
    { x: PLAZA_CENTER_X + 42, y: 453 },
  ]) {
    ctx.fillStyle = "rgba(76, 51, 31, 0.2)";
    ctx.beginPath();
    ctx.ellipse(fence.x + 18, fence.y + 13, 23, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#7b5233";
    ctx.fillRect(fence.x, fence.y + 2, 36, 4);
    ctx.fillStyle = "#a87648";
    ctx.fillRect(fence.x, fence.y - 3, 36, 4);
    ctx.fillStyle = "#69452d";
    for (const postX of [fence.x, fence.x + 16, fence.x + 32]) {
      ctx.fillRect(postX, fence.y - 7, 4, 17);
    }
    ctx.strokeStyle = "#4b3324";
    ctx.lineWidth = 1;
    ctx.strokeRect(fence.x, fence.y - 3, 36, 4);
    ctx.strokeRect(fence.x, fence.y + 2, 36, 4);
  }

  ctx.fillStyle = "rgba(76, 51, 31, 0.25)";
  ctx.beginPath();
  ctx.ellipse(PLAZA_CENTER_X - 75, 415, 25, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#543923";
  ctx.beginPath();
  ctx.ellipse(PLAZA_CENTER_X - 75, 394, 24, 17, -0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#a87445";
  ctx.beginPath();
  ctx.ellipse(PLAZA_CENTER_X - 75, 394, 19, 12, -0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#68462d";
  ctx.lineWidth = 2;
  for (let index = 0; index < 8; index += 1) {
    const angle = index * Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(PLAZA_CENTER_X - 75, 394);
    ctx.lineTo(PLAZA_CENTER_X - 75 + Math.cos(angle) * 17, 394 + Math.sin(angle) * 10);
    ctx.stroke();
  }
  ctx.fillStyle = "#583b28";
  ctx.beginPath();
  ctx.ellipse(PLAZA_CENTER_X - 75, 394, 5, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(76, 51, 31, 0.25)";
  ctx.beginPath();
  ctx.ellipse(PLAZA_CENTER_X + 75, 416, 19, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#8b5a36";
  ctx.strokeStyle = "#493020";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PLAZA_CENTER_X + 61, 382);
  ctx.lineTo(PLAZA_CENTER_X + 89, 382);
  ctx.lineTo(PLAZA_CENTER_X + 86, 409);
  ctx.quadraticCurveTo(PLAZA_CENTER_X + 75, 416, PLAZA_CENTER_X + 64, 409);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "#d1a16a";
  ctx.lineWidth = 2;
  for (const offset of [68, 76, 84]) {
    ctx.beginPath();
    ctx.moveTo(PLAZA_CENTER_X + offset, 385);
    ctx.lineTo(PLAZA_CENTER_X + offset, 410 - Math.abs(75 - offset) * 0.4);
    ctx.stroke();
  }
  ctx.strokeStyle = "#5e432d";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PLAZA_CENTER_X + 62, 390);
  ctx.quadraticCurveTo(PLAZA_CENTER_X + 75, 395, PLAZA_CENTER_X + 88, 390);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(PLAZA_CENTER_X + 63, 402);
  ctx.quadraticCurveTo(PLAZA_CENTER_X + 75, 407, PLAZA_CENTER_X + 87, 402);
  ctx.stroke();
  ctx.fillStyle = "#d1b58a";
  ctx.beginPath();
  ctx.ellipse(PLAZA_CENTER_X + 75, 382, 14, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  for (const cactus of cacti) {
    if (cactus.y > WORLD_HEIGHT - 50 && Math.abs(cactus.x - PLAZA_CENTER_X) < 90) continue;
    if (
      cactus.x > cameraX - 40 && cactus.x < cameraX + viewWidth + 40 &&
      cactus.y > cameraY - 80 && cactus.y < cameraY + viewHeight + 20
    ) {
      drawCactus(cactus.x, cactus.y);
    }
  }
  ctx.beginPath();
  ctx.ellipse(gameWorld.portal.x, gameWorld.portal.y + 20, 44, 16, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#b0472e";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#ffe09b";
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(gameWorld.portal.x - 12, gameWorld.portal.y + 18);
  ctx.lineTo(gameWorld.portal.x, gameWorld.portal.y + 27);
  ctx.lineTo(gameWorld.portal.x + 12, gameWorld.portal.y + 18);
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#ffe09b";
  ctx.stroke();
  }

  const renderTime = performance.now();
  for (let index = shots.length - 1; index >= 0; index--) {
    const shot = shots[index];
    const age = renderTime - shot.startedAt;
    if (age >= SHOT_LIFETIME) {
      shots.splice(index, 1);
      continue;
    }

    const distance = SHOT_SPEED * age / 1000;
    const x = shot.x + shot.dx * distance;
    const y = shot.y + shot.dy * distance;
    ctx.beginPath();
    ctx.moveTo(x - shot.dx * 12, y - shot.dy * 12);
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
