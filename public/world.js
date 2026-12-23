(function (root) {
  const world = {
    width: 2700,
    height: 1020,
    minX: 60,
    minY: 75,
    maxY: 975,
    cameraZoom: 1.5,
    portal: { x: 1350, y: 930 },
    returnPortal: { x: 1350, y: 570 },
  };
  world.viewWidth = 1000 / world.cameraZoom;
  world.viewHeight = 625 / world.cameraZoom;
  world.cameraFor = (x, y) => ({
    x: Math.max(0, Math.min(world.width - world.viewWidth, x - world.viewWidth / 2)),
    y: Math.max(0, Math.min(world.height - world.viewHeight, y - world.viewHeight / 2)),
  });
  world.isPortalVisible = (x, y) => {
    const camera = world.cameraFor(x, y);
    return world.portal.x >= camera.x && world.portal.x <= camera.x + world.viewWidth &&
      world.portal.y >= camera.y && world.portal.y <= camera.y + world.viewHeight;
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = world;
  } else {
    root.gameWorld = world;
  }
})(globalThis);
