(function (root) {
  const world = {
    width: 1800,
    height: 680,
    minX: 60,
    minY: 210,
    maxY: 635,
    portal: { minX: 780, maxX: 1020, minY: 580 },
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = world;
  } else {
    root.gameWorld = world;
  }
})(globalThis);
