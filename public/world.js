(function (root) {
  const world = {
    width: 2800,
    height: 1575,
    originalHeight: 1575,
    minX: 60,
    minY: 75,
    maxY: 1530,
    cameraZoom: 1.5,
    plaza: { x: 1265, y: 715 },
    portal: { x: 1235, y: 1505 },
    returnPortal: { x: 1375, y: 85 },
    portalRange: 110,
    forestClearing: { x: 1510, y: 1050 },
    treeRange: 125,
    pickupRange: 100,
  };
  world.mapHeight = (mapId) => mapId === "blank" ? world.originalHeight : world.height;
  world.maxYFor = (mapId) => world.mapHeight(mapId) - 45;
  const imageScale = world.width / 1344;
  world.forestTrees = [
    [70, 125], [195, 158], [133, 239], [262, 96], [328, 175], [390, 108],
    [487, 167], [787, 84], [856, 199], [923, 126], [1042, 141], [1136, 148],
    [1192, 240], [1270, 130], [16, 334], [80, 442], [206, 509], [427, 414],
    [617, 304], [840, 395], [974, 236], [1100, 307], [1253, 338], [1024, 395],
    [1173, 456], [35, 632], [98, 716], [464, 596], [527, 724], [676, 533],
    [913, 624], [827, 711], [1000, 713], [1246, 623], [425, 754],
  ].map(([x, y], index) => ({ id: `tree-${index + 1}`, x: x * imageScale, y: Math.min(y * imageScale, world.maxY) }));
  world.buildings = [
    [130, 62, 249, 169], [255, 207, 367, 316], [398, 185, 509, 302],
    [682, 50, 767, 138], [943, 67, 1029, 149], [687, 190, 817, 303],
    [846, 219, 938, 307], [1046, 210, 1126, 287], [410, 373, 524, 481],
    [703, 371, 816, 479], [834, 527, 928, 614], [904, 573, 999, 662],
  ].map(([left, top, right, bottom]) => ({
    left: left * imageScale, top: top * imageScale,
    right: right * imageScale, bottom: bottom * imageScale,
  }));
  world.characterRadius = 10;

  world.isWalkable = (x, y, mapId = "town") => mapId !== "town" ||
    !world.buildings.some((b) => x > b.left - world.characterRadius &&
      x < b.right + world.characterRadius && y > b.top - world.characterRadius &&
      y < b.bottom + world.characterRadius);

  world.move = (from, destination, mapId = "town") => {
    let x = Math.max(world.minX, Math.min(world.width - world.minX, destination.x));
    let y = Math.max(world.minY, Math.min(world.maxYFor(mapId), destination.y));
    if (mapId !== "town") return { x, y };

    const radius = world.characterRadius;
    for (const b of world.buildings) {
      if (from.y <= b.top - radius || from.y >= b.bottom + radius) continue;
      if (from.x <= b.left - radius && x > b.left - radius) x = Math.min(x, b.left - radius);
      if (from.x >= b.right + radius && x < b.right + radius) x = Math.max(x, b.right + radius);
    }
    for (const b of world.buildings) {
      if (x <= b.left - radius || x >= b.right + radius) continue;
      if (from.y <= b.top - radius && y > b.top - radius) y = Math.min(y, b.top - radius);
      if (from.y >= b.bottom + radius && y < b.bottom + radius) y = Math.max(y, b.bottom + radius);
    }
    return { x, y };
  };

  world.wallDistance = (x, y, dx, dy, maxDistance, mapId = "town") => {
    if (mapId !== "town") return null;
    let nearest = null;
    for (const b of world.buildings) {
      let enter = 0;
      let exit = maxDistance;
      for (const [origin, direction, min, max] of [
        [x, dx, b.left, b.right], [y, dy, b.top, b.bottom],
      ]) {
        if (direction === 0) {
          if (origin < min || origin > max) { exit = -1; break; }
        } else {
          const a = (min - origin) / direction;
          const z = (max - origin) / direction;
          enter = Math.max(enter, Math.min(a, z));
          exit = Math.min(exit, Math.max(a, z));
        }
      }
      if (enter <= exit && (nearest === null || enter < nearest)) nearest = enter;
    }
    return nearest;
  };
  world.viewWidth = 1000 / world.cameraZoom;
  world.viewHeight = 625 / world.cameraZoom;
  world.cameraFor = (x, y, mapId = "town") => ({
    x: Math.max(0, Math.min(world.width - world.viewWidth, x - world.viewWidth / 2)),
    y: Math.max(0, Math.min(world.mapHeight(mapId) - world.viewHeight, y - world.viewHeight / 2)),
  });
  world.portalFor = (mapId) => mapId === "blank" ? world.returnPortal : world.portal;
  world.isNearPortal = (x, y, mapId) => {
    const portal = world.portalFor(mapId);
    return Math.hypot(x - portal.x, y - portal.y) <= world.portalRange;
  };
  world.mapEntry = (mapId) => {
    const portal = world.portalFor(mapId);
    return { x: portal.x, y: portal.y + (mapId === "blank" ? 65 : -65) };
  };
  world.isPortalVisible = (x, y, mapId = "town") => {
    const portal = world.portalFor(mapId);
    const camera = world.cameraFor(x, y, mapId);
    return portal.x >= camera.x && portal.x <= camera.x + world.viewWidth &&
      portal.y >= camera.y && portal.y <= camera.y + world.viewHeight;
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = world;
  } else {
    root.gameWorld = world;
  }
})(globalThis);
