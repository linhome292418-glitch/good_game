(function (root) {
  function drawForest(ctx, world) {
    const cx = world.width / 2;
    const cy = world.height / 2;

    function ellipse(x, y, rx, ry, color) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }

    function polygon(points, color, outline = "#59412b") {
      ctx.beginPath();
      ctx.moveTo(points[0][0], points[0][1]);
      for (const [x, y] of points.slice(1)) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    function tree(x, y, size = 1, color = "#3e7041") {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(size, size);
      ellipse(0, 4, 33, 9, "rgba(42,65,28,.25)");
      ctx.fillStyle = "#795335";
      ctx.fillRect(-6, -30, 12, 32);
      polygon([[-27, -24], [0, -75], [27, -24]], color, "#315231");
      polygon([[-25, -42], [0, -91], [25, -42]], color, "#315231");
      polygon([[-19, -62], [0, -105], [19, -62]], color, "#315231");
      ctx.restore();
    }

    function cabin(x, y, roof, label = "") {
      ctx.save();
      ctx.translate(x, y);
      ellipse(4, 8, 84, 16, "rgba(49,67,30,.24)");
      polygon([[-70, -68], [28, -68], [65, -48], [65, 0], [-70, 0]], "#ad7544");
      polygon([[28, -68], [65, -48], [65, 0], [28, -12]], "#916139");
      for (let line = -53; line < -8; line += 13) {
        ctx.strokeStyle = "#795031";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-68, line);
        ctx.lineTo(27, line);
        ctx.stroke();
      }
      polygon([[-82, -67], [-33, -109], [33, -109], [76, -67], [28, -57], [-24, -86]], roof);
      polygon([[-82, -67], [-33, -109], [-24, -86], [28, -57], [-24, -53]], roof);
      ctx.fillStyle = "#553824";
      ctx.fillRect(-20, -44, 25, 44);
      ctx.fillStyle = "#e3c18c";
      ctx.fillRect(-57, -43, 22, 21);
      ctx.fillRect(12, -43, 17, 21);
      ctx.strokeStyle = "#573e2a";
      ctx.lineWidth = 2;
      ctx.strokeRect(-57, -43, 22, 21);
      ctx.strokeRect(12, -43, 17, 21);
      if (label) {
        ctx.fillStyle = "#efdbaf";
        ctx.fillRect(-54, -65, 83, 16);
        ctx.fillStyle = "#503e29";
        ctx.font = "bold 11px Georgia";
        ctx.textAlign = "center";
        ctx.fillText(label, -12, -53, 78);
      }
      ctx.fillStyle = "#805739";
      ctx.fillRect(-74, 0, 133, 6);
      ctx.restore();
    }

    function tent(x, y, color) {
      ellipse(x, y + 3, 43, 10, "rgba(49,67,30,.25)");
      polygon([[x - 37, y], [x, y - 61], [x + 38, y], [x + 17, y + 6]], color);
      polygon([[x, y - 61], [x + 6, y + 2], [x + 38, y]], "#d1b785");
      ctx.strokeStyle = "#69513a";
      ctx.beginPath();
      ctx.moveTo(x, y - 61);
      ctx.lineTo(x - 12, y + 4);
      ctx.stroke();
    }

    function campfire(x, y) {
      ellipse(x, y + 3, 29, 12, "#776e59");
      ellipse(x, y + 1, 21, 8, "#4e4235");
      polygon([[x - 11, y], [x - 5, y - 15], [x, y - 9], [x + 5, y - 25], [x + 12, y]], "#e99035", "#ae6328");
      polygon([[x - 5, y], [x, y - 12], [x + 6, y]], "#f8d26e", "#e7a847");
    }

    function vehicle(x, y, color) {
      ctx.save();
      ctx.translate(x, y);
      ellipse(0, 5, 58, 12, "rgba(49,67,30,.25)");
      polygon([[-51, -29], [8, -29], [30, -20], [48, -15], [48, 0], [-51, 0]], color);
      polygon([[-15, -28], [5, -28], [23, -18], [-15, -18]], "#9bc5bd");
      ctx.fillStyle = "#333c32";
      for (const wheel of [-30, 29]) {
        ctx.beginPath();
        ctx.arc(wheel, 1, 9, 0, Math.PI * 2);
        ctx.fill();
        ellipse(wheel, 1, 4, 4, "#c2b9a2");
      }
      ctx.restore();
    }

    function bench(x, y) {
      ctx.fillStyle = "#79502e";
      ctx.fillRect(x - 22, y - 13, 44, 8);
      ctx.fillRect(x - 20, y - 2, 40, 8);
      ctx.fillRect(x - 18, y + 4, 4, 9);
      ctx.fillRect(x + 14, y + 4, 4, 9);
      ctx.strokeStyle = "#513a25";
      ctx.strokeRect(x - 22, y - 13, 44, 8);
    }

    function picnicTable(x, y) {
      ctx.fillStyle = "#79502e";
      ctx.fillRect(x - 28, y - 12, 56, 14);
      ctx.fillRect(x - 33, y + 5, 66, 6);
      ctx.fillRect(x - 20, y + 9, 4, 10);
      ctx.fillRect(x + 16, y + 9, 4, 10);
      ctx.strokeStyle = "#513a25";
      ctx.strokeRect(x - 28, y - 12, 56, 14);
    }

    function logs(x, y) {
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i < 4 - row; i++) {
          ctx.fillStyle = "#805635";
          ctx.fillRect(x + i * 14 + row * 7, y - row * 10, 23, 10);
          ellipse(x + i * 14 + row * 7, y + 5 - row * 10, 5, 5, "#c59a63");
        }
      }
    }

    function fence(x, y) {
      ctx.fillStyle = "#835b35";
      ctx.fillRect(x, y - 15, 110, 5);
      ctx.fillRect(x, y - 3, 110, 5);
      for (let post = 0; post <= 100; post += 25) ctx.fillRect(x + post, y - 22, 6, 32);
    }

    ctx.save();
    ctx.fillStyle = "#a9c46f";
    ctx.fillRect(0, 0, world.width, world.height);
    for (let x = 35; x < world.width; x += 87) {
      for (let y = 35; y < world.height; y += 73) {
        ctx.fillStyle = (x + y) % 3 ? "rgba(92,139,61,.19)" : "rgba(237,213,138,.25)";
        ctx.fillRect(x + (y % 23), y + (x % 17), 4, 3);
      }
    }

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const [width, color] of [[170, "#c39a60"], [154, "#e5bf83"]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(-100, cy);
      ctx.lineTo(world.width + 100, cy);
      ctx.moveTo(cx, -100);
      ctx.lineTo(cx, world.height + 100);
      ctx.stroke();
    }
    ctx.lineWidth = 48;
    ctx.strokeStyle = "#d9b477";
    for (const [x, y, dx, dy] of [
      [cx - 80, cy - 40, -630, -280], [cx + 80, cy - 40, 650, -280],
      [cx - 80, cy + 40, -650, 310], [cx + 80, cy + 40, 620, 310],
    ]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + dx * 0.18, y + dy, x + dx * 0.7, y + dy, x + dx, y + dy);
      ctx.stroke();
    }

    for (let x = 25; x < world.width; x += 73) {
      if (Math.abs(x - cx) < 120) continue;
      tree(x, 65 + ((x * 7) % 36), 0.8 + (x % 4) * 0.06);
      tree(x + 20, world.height - 5 - ((x * 3) % 32), 0.9, "#385f39");
    }
    for (const [x, y] of [
      [cx - 1120, cy - 230], [cx - 1030, cy - 260], [cx - 870, cy - 260],
      [cx - 710, cy - 200], [cx - 520, cy - 250], [cx - 300, cy - 240],
      [cx + 175, cy - 250], [cx + 530, cy - 250], [cx + 780, cy - 230], [cx + 1030, cy - 230],
      [cx - 1150, cy + 250], [cx - 1030, cy + 285], [cx - 800, cy + 290],
      [cx - 650, cy + 225], [cx - 260, cy + 240], [cx + 430, cy + 270],
      [cx + 650, cy + 290], [cx + 880, cy + 240], [cx + 1100, cy + 270],
    ]) tree(x, y, 0.9);

    cabin(cx - 1010, cy - 180, "#828b82");
    cabin(cx - 630, cy - 130, "#899891", "RANGER");
    cabin(cx - 390, cy - 160, "#457356");
    cabin(cx + 290, cy - 160, "#775335", "CAMP STORE");
    cabin(cx + 535, cy - 130, "#8c8a77", "MARKET");
    cabin(cx + 810, cy - 140, "#88928b", "SHOP");
    cabin(cx + 280, cy - 290, "#79563a");
    cabin(cx + 670, cy - 280, "#79563a");
    cabin(cx - 400, cy + 200, "#4a7758");
    cabin(cx + 280, cy + 200, "#79563a");
    cabin(cx + 540, cy + 350, "#79563a");
    cabin(cx + 730, cy + 390, "#79563a");
    tent(cx - 730, cy + 355, "#d8aa4d");
    tent(cx - 630, cy + 400, "#bf694b");
    tent(cx + 420, cy - 310, "#e1c99a");
    tent(cx + 570, cy - 315, "#e9d8a6");
    tent(cx + 890, cy - 230, "#c46d53");
    campfire(cx - 565, cy + 350);
    campfire(cx - 880, cy - 250);
    campfire(cx + 500, cy - 255);
    vehicle(cx - 950, cy - 85, "#d0d5bf");
    vehicle(cx - 1020, cy + 365, "#d9ded0");
    vehicle(cx + 945, cy + 175, "#839b72");
    vehicle(cx + 1100, cy + 240, "#77a7a5");
    vehicle(cx + 1020, cy + 350, "#ddd9c5");
    for (const [x, y] of [[-490, 255], [-670, 330], [470, -230], [600, -225], [690, 415]]) {
      picnicTable(cx + x, cy + y);
    }
    logs(cx - 880, cy - 290);
    logs(cx + 350, cy + 280);
    logs(cx + 950, cy - 290);
    fence(cx - 1220, cy + 90);
    fence(cx + 960, cy + 95);

    ellipse(cx, cy, 115, 84, "#80a852");
    ellipse(cx, cy, 102, 72, "#a9c66e");
    ellipse(cx, cy + 7, 42, 27, "#7a7866");
    ellipse(cx, cy + 2, 36, 22, "#d2c7a8");
    ellipse(cx, cy, 29, 17, "#79b6bf");
    ellipse(cx, cy - 4, 12, 8, "#d2c7a8");
    ctx.strokeStyle = "#d9f1e8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 4);
    ctx.quadraticCurveTo(cx - 10, cy - 31, cx - 18, cy - 14);
    ctx.moveTo(cx, cy - 4);
    ctx.quadraticCurveTo(cx + 10, cy - 31, cx + 18, cy - 14);
    ctx.stroke();
    for (const [x, y] of [[-90, -42], [90, -42], [-90, 50], [90, 50]]) bench(cx + x, cy + y);
    ctx.restore();
  }

  root.drawForest = drawForest;
})(globalThis);
