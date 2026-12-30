const test = require("node:test");
const assert = require("node:assert/strict");
const world = require("../public/world.js");

test("swept movement stops at buildings, slides along walls, and leaves open areas clear", () => {
  const b = world.buildings[1];
  const y = (b.top + b.bottom) / 2;
  const before = { x: b.left - 100, y };
  assert.deepEqual(world.move(before, { x: b.right + 100, y }), {
    x: b.left - world.characterRadius, y,
  });
  assert.deepEqual(world.move(before, { x: b.right + 100, y: y + 20 }), {
    x: b.left - world.characterRadius, y: y + 20,
  });
  assert.equal(world.isWalkable((b.left + b.right) / 2, y), false);
  assert.equal(world.isWalkable(world.plaza.x, world.plaza.y), true);
  assert.equal(world.isWalkable(world.portal.x, world.portal.y), true);
  assert.deepEqual(world.move(before, { x: b.right + 100, y }, "blank"), {
    x: b.right + 100, y,
  });
  for (const building of world.buildings) {
    const midpoint = { x: (building.left + building.right) / 2, y: (building.top + building.bottom) / 2 };
    assert.equal(world.isWalkable(midpoint.x, midpoint.y), false);
    const start = { x: building.left - 100, y: midpoint.y };
    const end = world.move(start, { x: building.right + 100, y: midpoint.y });
    assert.ok(end.x <= building.left - world.characterRadius);
  }
  assert.deepEqual(world.move({ x: world.plaza.x, y: world.plaza.y },
    { x: world.portal.x, y: world.portal.y }), world.portal);
});

test("rays hit the nearest building and ignore walls in the blank map", () => {
  const b = world.buildings[1];
  const y = (b.top + b.bottom) / 2;
  assert.equal(world.wallDistance(b.left - 100, y, 1, 0, 600), 100);
  assert.equal(world.wallDistance(b.left - 100, y, 1, 0, 50), null);
  assert.equal(world.wallDistance(b.left - 100, y, 1, 0, 600, "blank"), null);
  assert.equal(world.wallDistance(b.left - 100, y, -1, 0, 50), null);
});

test("southern forest is a separate map and town retains its original boundary", () => {
  const entrance = world.mapEntry("blank");
  assert.deepEqual(entrance, { x: world.returnPortal.x, y: world.returnPortal.y + 65 });
  assert.deepEqual(world.mapEntry("town"), { x: world.portal.x, y: world.portal.y - 65 });
  assert.ok(world.portal.y >= world.maxY - 30);
  assert.ok(world.returnPortal.y <= world.minY + 10);
  assert.equal(world.isWalkable(world.mapEntry("town").x, world.mapEntry("town").y, "town"), true);
  assert.equal(world.isPortalVisible(world.mapEntry("town").x, world.mapEntry("town").y, "town"), true);
  assert.equal(world.isPortalVisible(entrance.x, entrance.y, "blank"), true);
  assert.equal(world.isNearPortal(world.portal.x, world.portal.y, "town"), true);
  assert.equal(world.isNearPortal(world.portal.x, world.portal.y + world.portalRange + 1, "town"), false);
  assert.equal(world.isNearPortal(world.returnPortal.x, world.returnPortal.y, "blank"), true);
  assert.deepEqual(world.move(entrance, world.forestClearing, "blank"), world.forestClearing);
  assert.equal(world.isWalkable(world.forestClearing.x, world.forestClearing.y, "blank"), true);
  assert.equal(world.move(world.portal, { x: world.portal.x, y: world.height + 100 }).y, 1530);
});
