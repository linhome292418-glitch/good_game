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

const players = new Map();
const keys = new Set();
let socket;
let selfId;
let authToken = sessionStorage.getItem("gameToken");
let authMode = "register";
let connected = false;
let lastFrameTime = performance.now();
let lastMoveSentTime = 0;
const MOVE_SPEED = 620;
const NETWORK_SEND_INTERVAL = 20;
const REMOTE_RENDER_DELAY = 100;
const movementKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d"]);
const WORLD_WIDTH = 1000;
const WORLD_HEIGHT = 680;
const CAMERA_ZOOM = 1;
const TOWN_LAYOUT_SCALE = 0.4;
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
      players.clear();
      for (const player of message.players) {
        if (player.id !== selfId) {
          player.snapshots = [{ x: player.x, y: player.y, time: performance.now() - REMOTE_RENDER_DELAY }];
        }
        players.set(player.id, player);
      }
      chatMessages.replaceChildren();
      for (const chatMessage of message.chatHistory || []) appendChatMessage(chatMessage);
      chatInput.disabled = false;
      chatSend.disabled = false;
      status.textContent = `線上 ${players.size} 人`;
    } else if (message.type === "playerJoined") {
      message.player.snapshots = [{
        x: message.player.x,
        y: message.player.y,
        time: performance.now() - REMOTE_RENDER_DELAY,
      }];
      players.set(message.player.id, message.player);
      status.textContent = `線上 ${players.size} 人`;
    } else if (message.type === "playerMoved") {
      const player = players.get(message.id);
      if (player && message.id !== selfId) {
        recordPosition(player, message.x, message.y, performance.now());
      }
    } else if (message.type === "playerLeft") {
      players.delete(message.id);
      status.textContent = `線上 ${players.size} 人`;
    } else if (message.type === "chatMessage") {
      appendChatMessage(message.message);
    }
  });

  socket.addEventListener("close", () => {
    selfId = null;
    chatInput.disabled = true;
    chatSend.disabled = true;
    status.textContent = "連線已中斷，正在重連...";
    setTimeout(connect, 1500);
  });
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
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (!movementKeys.has(key)) return;
  if (key.startsWith("Arrow")) event.preventDefault();
  keys.add(key);
});

window.addEventListener("keyup", (event) => {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  keys.delete(key);
});

window.addEventListener("blur", () => keys.clear());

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
  if (self) {
    let dx = 0;
    let dy = 0;
    if (keys.has("ArrowLeft") || keys.has("a")) dx--;
    if (keys.has("ArrowRight") || keys.has("d")) dx++;
    if (keys.has("ArrowUp") || keys.has("w")) dy--;
    if (keys.has("ArrowDown") || keys.has("s")) dy++;
    if (dx || dy) {
      const scale = dx && dy ? Math.SQRT1_2 : 1;
      const distance = MOVE_SPEED * elapsedSeconds;
      self.x = Math.max(60, Math.min(WORLD_WIDTH - 60, self.x + dx * distance * scale));
      self.y = Math.max(210, Math.min(WORLD_HEIGHT - 45, self.y + dy * distance * scale));
      if (now - lastMoveSentTime >= NETWORK_SEND_INTERVAL) {
        socket.send(JSON.stringify({ type: "move", x: self.x, y: self.y }));
        lastMoveSentTime = now;
      }
    }
  }

  const renderTime = now - REMOTE_RENDER_DELAY;
  for (const player of players.values()) {
    if (player.id === selfId || !player.snapshots?.length) continue;

    while (player.snapshots.length > 2 && player.snapshots[1].time <= renderTime) {
      player.snapshots.shift();
    }

    const [from, to] = player.snapshots;
    if (!to || to.time <= from.time || renderTime <= from.time) {
      player.x = from.x;
      player.y = from.y;
      continue;
    }

    const progress = Math.min(1, (renderTime - from.time) / (to.time - from.time));
    player.x = from.x + (to.x - from.x) * progress;
    player.y = from.y + (to.y - from.y) * progress;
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
    x * TOWN_LAYOUT_SCALE,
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
  const viewWidth = canvas.width / CAMERA_ZOOM;
  const viewHeight = canvas.height / CAMERA_ZOOM;
  const cameraX = self
    ? Math.max(0, Math.min(WORLD_WIDTH - viewWidth, self.x - viewWidth / 2))
    : 0;
  const cameraY = self
    ? Math.max(0, Math.min(WORLD_HEIGHT - viewHeight, self.y - viewHeight / 2))
    : 0;

  ctx.fillStyle = "#d7b778";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(CAMERA_ZOOM, CAMERA_ZOOM);
  ctx.translate(-cameraX, -cameraY);

  ctx.fillStyle = "#d7b778";
  ctx.fillRect(cameraX, cameraY, viewWidth, viewHeight);

  const firstTextureX = Math.floor(cameraX / 83) * 83;
  const firstTextureY = Math.floor(cameraY / 71) * 71;
  ctx.fillStyle = "rgba(119, 82, 43, 0.14)";
  for (let x = firstTextureX; x < cameraX + viewWidth; x += 83) {
    for (let y = firstTextureY; y < cameraY + viewHeight; y += 71) {
      ctx.fillRect(x + ((x + y) % 29), y + ((x * 3 + y) % 19), 3, 2);
    }
  }

  ctx.fillStyle = "#c49a5d";
  ctx.fillRect(0, 110, WORLD_WIDTH, 90);
  ctx.fillRect(480, 200, 50, WORLD_HEIGHT - 200);
  ctx.fillStyle = "#ead19a";
  ctx.fillRect(0, 132, WORLD_WIDTH, 46);
  ctx.fillRect(495, 200, 20, WORLD_HEIGHT - 200);
  ctx.fillStyle = "rgba(109, 73, 43, 0.22)";
  for (let x = Math.floor(cameraX / 60) * 60; x < cameraX + viewWidth; x += 60) {
    ctx.fillRect(x, 153, 30, 4);
  }
  for (let y = Math.floor(cameraY / 60) * 60; y < cameraY + viewHeight; y += 60) {
    ctx.fillRect(503, y, 3, 30);
  }

  drawTownBuilding(475, 0, 150, 120, "SALOON", {
    wall: "#a65a3c", roof: "#493021", roofTrim: "#745136", plank: "#75442f",
    sign: "#512c21", trim: "#e0b96f", signText: "#f6e2ae", glass: "#ad9065",
    door: "#54331f", front: "stepped", awning: "#a74932", columns: true, hangingSign: true,
  });
  drawTownBuilding(875, 0, 150, 120, "GENERAL STORE", {
    wall: "#c18b50", roof: "#514131", roofTrim: "#7d613d", plank: "#88613c",
    sign: "#3e5a43", trim: "#e0c17f", signText: "#fff0c8", glass: "#b5c99e",
    door: "#634225", front: "gable", awning: "#648252",
  });
  drawTownBuilding(1275, 0, 155, 120, "BANK", {
    wall: "#c5b28a", roof: "#665a4b", roofTrim: "#948568", plank: "#968461",
    sign: "#62523a", trim: "#e1cc91", signText: "#fff1ca", glass: "#d2bd86",
    door: "#4c3929", front: "stepped", columns: true,
  });
  drawTownBuilding(1687, 0, 145, 120, "SHERIFF", {
    wall: "#aeb8aa", roof: "#475760", roofTrim: "#718188", plank: "#77877e",
    sign: "#394b55", trim: "#e8c775", signText: "#fff0c8", glass: "#c8c69e",
    door: "#394851", front: "gable", bars: true,
  });
  drawTownBuilding(2062, 0, 165, 120, "HOTEL", {
    wall: "#8b4e43", roof: "#49302b", roofTrim: "#795044", plank: "#71453b",
    sign: "#53312c", trim: "#e5bd79", signText: "#fff0c8", glass: "#c39a68",
    door: "#503026", front: "curved", awning: "#b86450", columns: true, hangingSign: true,
  });

  drawTownBuilding(160, 750, 120, 100, "STABLES", {
    wall: "#8d6743", roof: "#563b2b", roofTrim: "#78563a", plank: "#755336",
    sign: "#503a28", trim: "#d2ad71", signText: "#f2dfb7", glass: "#a68b62",
    door: "#543a27", front: "gable",
  });
  drawTownBuilding(535, 800, 125, 100, "RANCH", {
    wall: "#b98754", roof: "#69472e", roofTrim: "#8e6844", plank: "#8e6946",
    sign: "#65452d", trim: "#e4c487", signText: "#fff0c8", glass: "#c2a66f",
    door: "#5c3c25", front: "curved", columns: true,
  });
  drawTownBuilding(1650, 800, 125, 100, "CHAPEL", {
    wall: "#d0bd96", roof: "#635a4c", roofTrim: "#8b806b", plank: "#a28c68",
    sign: "#695640", trim: "#eee0bb", signText: "#fff5dc", glass: "#9daea1",
    door: "#5a493a", front: "gable",
  });
  drawTownBuilding(2012, 750, 145, 100, "TRADING POST", {
    wall: "#9a6849", roof: "#4a3b32", roofTrim: "#7e6043", plank: "#80593c",
    sign: "#3d5a50", trim: "#dfbd79", signText: "#fff0c8", glass: "#b9b48a",
    door: "#563c29", front: "stepped", awning: "#58786a",
  });

  ctx.fillStyle = "#765238";
  ctx.beginPath();
  ctx.ellipse(560, 475, 22, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#9c744b";
  ctx.fillRect(543, 456, 34, 28);
  ctx.strokeStyle = "#4d3827";
  ctx.lineWidth = 5;
  ctx.strokeRect(543, 456, 34, 28);
  ctx.beginPath();
  ctx.moveTo(537, 456);
  ctx.lineTo(560, 440);
  ctx.lineTo(583, 456);
  ctx.stroke();

  for (const cactus of cacti) {
    if (
      cactus.x > cameraX - 40 && cactus.x < cameraX + viewWidth + 40 &&
      cactus.y > cameraY - 80 && cactus.y < cameraY + viewHeight + 20
    ) {
      drawCactus(cactus.x, cactus.y);
    }
  }

  for (const player of players.values()) {
    const x = player.x;
    const y = player.y;
    const outline = "#493827";
    const skin = "#d9b18a";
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
