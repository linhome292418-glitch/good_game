(function (root) {
  const world = {
    width: 1800,
    height: 680,
    minX: 60,
    minY: 210,
    maxY: 635,
    cameraZoom: 1.5,
    portal: { x: 900, y: 605, minX: 850, maxX: 950, minY: 610 },
    returnPortal: { x: 900, y: 400 },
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
