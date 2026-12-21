// The 3D tray of fund tokens. Each ball is 100 tokens. Locked balls pull back
// on a red cord when dragged; the answer comes from the `onTry` callback.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { h } from "./dom.js";

const BLUE = "#2f7cf6";
const YELLOW = "#f5b81f";
const RED = "#ff4a3d";
const RADIUS = 0.72;
const ZONE = new THREE.Vector3(5.7, -0.3, 0);
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

const slot = (i) => new THREE.Vector3(-6.3 + (i % 5) * 1.78, 0.75 - Math.floor(i / 5) * 1.9, 0);

function canvasTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The skin of a ball, with "100" on the side facing the viewer. */
const skin = (fill, ink) => canvasTexture(1024, 512, (c) => {
  c.fillStyle = fill;
  c.fillRect(0, 0, 1024, 512);
  c.fillStyle = ink;
  c.font = "800 92px Unbounded, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("100", 256, 258);
});

function caption(text) {
  const texture = canvasTexture(640, 96, (c) => {
    c.fillStyle = "#b9c3e3";
    c.font = "500 46px 'Red Hat Display', sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 320, 48);
  });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(4, 0.6, 1);
  return sprite;
}

const gloss = (options) => new THREE.MeshPhysicalMaterial({
  roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 0.35, ...options,
});

function pipe(points, color, radius) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 120, radius, 20), gloss({ color }));
}

function scenery() {
  const group = new THREE.Group();
  group.add(
    pipe([[-11, -4.4, -2], [-8.6, -2, -2.4], [-7.9, 2.9, -2.6], [-4, 4, -3], [1, 3.8, -3]], BLUE, 0.3),
    pipe([[-9, -3.6, -1.6], [-1, -3.6, -2], [2.5, -2.4, -2], [6.5, -3.2, -1.5], [11, -2.8, -1]], "#e5342b", 0.24),
    pipe([[1.5, 5, -3], [2, 2.6, -2.5], [6.8, 2.6, -2.5], [8.4, 0, -2.5], [11, -0.4, -2]], "#22348a", 0.42),
  );
  const tray = new THREE.Mesh(
    new RoundedBoxGeometry(10, 4.9, 0.5, 6, 0.45),
    gloss({ color: "#1b2756", roughness: 0.85, clearcoat: 0, envMapIntensity: 0.12 }),
  );
  tray.position.set(-2.75, -0.2, -1.15);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.14, 24, 90), gloss({ color: "#4a578a" }));
  ring.position.copy(ZONE).setZ(-0.8);
  const mine = caption("Your Stayput account");
  mine.position.set(-2.75, 2.75, 0);
  const theirs = caption("Your wallet");
  theirs.position.set(ZONE.x, ZONE.y - 2.05, 0);
  group.add(tray, ring, mine, theirs);
  return group;
}

/**
 * @param {(t: {locked: boolean}) => Promise<boolean>} onTry resolves true if the
 *   token was really allowed to leave.
 */
export function createVault({ onTry }) {
  const element = h("div", { class: "vault" });
  const help = h("div", { class: "sr-actions" });
  let balls = [];
  let busy = false;

  const tryBall = async (ball) => {
    busy = true;
    ball.mode = "waiting";
    let accepted = false;
    try {
      accepted = await onTry({ locked: ball.locked });
    } finally {
      busy = false;
      ball.mode = accepted ? "leaving" : "home";
      if (!accepted) ball.flash = 1;
    }
  };

  // Keyboard and screen reader route to the same two moves as dragging.
  const press = (locked) => () => {
    const ball = balls.findLast((b) => b.locked === locked && b.mode === "home");
    if (!ball || busy) return;
    ball.target.copy(locked ? ball.home.clone().add(new THREE.Vector3(1.1, 0.5, 0.6)) : ZONE);
    tryBall(ball);
  };
  help.append(
    h("button", { onclick: press(false) }, "Move free tokens to your wallet"),
    h("button", { onclick: press(true) }, "Try to move a locked token"),
  );

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    help.classList.remove("sr-actions");
    element.append(h("p", {}, "This browser cannot draw 3D. Use these buttons instead."), help);
    return { element, set() {}, dispose() {} };
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.domElement.setAttribute("aria-label", "Your fund tokens. Drag one to your wallet.");
  element.append(renderer.domElement, help);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const sun = new THREE.DirectionalLight("#ffffff", 2.2);
  sun.position.set(-4, 6, 8);
  scene.add(sun, new THREE.HemisphereLight("#dfe8ff", "#1a2450", 0.9), scenery());

  const camera = new THREE.PerspectiveCamera(30, 2, 0.1, 100);
  const geometry = new THREE.SphereGeometry(RADIUS, 64, 48);
  const clamp = new THREE.TorusGeometry(RADIUS * 1.12, 0.07, 16, 72, Math.PI * 1.6);
  let skins = {};
  const paintSkins = () => {
    skins = { free: skin(BLUE, "#ffffff"), locked: skin(YELLOW, "#3a2a00") };
    for (const b of balls) b.mesh.material.map = b.locked ? skins.locked : skins.free;
  };
  paintSkins();
  // Repaint once the web font has arrived.
  document.fonts.load("800 92px Unbounded").then(paintSkins);

  function makeBall(i) {
    const mesh = new THREE.Mesh(geometry, gloss({ map: skins.free }));
    const ring = new THREE.Mesh(clamp, gloss({ color: RED }));
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 1, 12),
      new THREE.MeshBasicMaterial({ color: RED }),
    );
    scene.add(mesh, ring, cord);
    const home = slot(i);
    mesh.position.copy(home);
    return {
      mesh, ring, cord, home, target: home.clone(), velocity: new THREE.Vector3(),
      mode: "home", locked: false, flash: 0, size: 1,
    };
  }

  const drop = (b) => scene.remove(b.mesh, b.ring, b.cord);

  /** Matches the balls to what the account really holds. */
  function set(next) {
    // A ball that has been sent is the one to remove, not whichever is last.
    balls.filter((b) => b.mode === "leaving").forEach(drop);
    balls = balls.filter((b) => b.mode !== "leaving");
    while (balls.length > next.total) drop(balls.pop());
    while (balls.length < next.total) balls.push(makeBall(balls.length));
    balls.forEach((b, i) => {
      b.locked = i < next.locked;
      b.home = slot(i);
      b.mesh.material.map = b.locked ? skins.locked : skins.free;
      if (b.mode !== "waiting") Object.assign(b, { mode: "home", size: 1 });
      b.mesh.userData.ball = b;
    });
  }

  // ------------------------------------------------------------- pointer

  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const pointer = new THREE.Vector2();
  let held = null;

  function aim(event) {
    const box = renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      -((event.clientY - box.top) / box.height) * 2 + 1,
    );
    ray.setFromCamera(pointer, camera);
  }
  const under = () => ray.intersectObjects(balls.map((b) => b.mesh))[0]?.object.userData.ball;

  renderer.domElement.addEventListener("pointerdown", (event) => {
    aim(event);
    const ball = under();
    if (!ball || busy || ball.mode !== "home") return;
    held = { ball, from: ray.ray.intersectPlane(plane, new THREE.Vector3()), moved: 0 };
    ball.mode = "held";
    renderer.domElement.setPointerCapture(event.pointerId);
  });

  renderer.domElement.addEventListener("pointermove", (event) => {
    aim(event);
    if (!held) {
      renderer.domElement.style.cursor = under() && !busy ? "grab" : "default";
      return;
    }
    renderer.domElement.style.cursor = "grabbing";
    const pull = ray.ray.intersectPlane(plane, new THREE.Vector3()).sub(held.from);
    held.moved = Math.max(held.moved, pull.length());
    // A locked ball gives way less and less the harder it is pulled.
    if (held.ball.locked && pull.length() > 1) pull.setLength(pull.length() ** 0.75);
    held.ball.target.copy(held.ball.home).add(pull).setZ(0.6);
  });

  const release = () => {
    if (!held) return;
    const { ball, moved } = held;
    held = null;
    const clicked = moved < 0.15;
    const reachedZone = ball.target.x > 2.8;
    if (ball.locked || clicked || reachedZone) {
      if (clicked) ball.target.copy(ball.locked ? ball.home.clone().add(new THREE.Vector3(1.1, 0.5, 0.6)) : ZONE);
      tryBall(ball);
    } else {
      ball.mode = "home";
    }
  };
  renderer.domElement.addEventListener("pointerup", release);
  renderer.domElement.addEventListener("pointercancel", release);

  // ------------------------------------------------------------- drawing

  const resize = new ResizeObserver(() => {
    const width = element.clientWidth;
    if (!width) return;
    const height = Math.round(Math.min(440, Math.max(240, width * 0.44)));
    renderer.setSize(width, height);
    camera.aspect = width / height;
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max(8.2 / (half * camera.aspect), 3.6 / half);
    camera.position.set(0, distance * 0.08, distance);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  });
  resize.observe(element);

  const up = new THREE.Vector3(0, 1, 0);
  const along = new THREE.Vector3();
  const timer = new THREE.Timer();
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 1 / 30);
    if (!element.isConnected) return;
    const t = timer.getElapsed();
    balls.forEach((b, i) => {
      const goal = b.mode === "home" ? b.home.clone() : b.mode === "leaving" ? ZONE.clone() : b.target.clone();
      if (b.mode === "home" && !calm) goal.y += Math.sin(t * 1.4 + i) * 0.05;
      if (b.mode === "waiting" && !calm) goal.x += Math.sin(t * 34) * (b.locked ? 0.045 : 0.02);
      // A damped spring, so a refused ball snaps back and overshoots.
      b.velocity.addScaledVector(goal.sub(b.mesh.position), 190 * dt).multiplyScalar(Math.exp(-11 * dt));
      b.mesh.position.addScaledVector(b.velocity, dt);
      b.size += ((b.mode === "leaving" ? 0 : 1) - b.size) * Math.min(1, dt * 5);
      b.mesh.scale.setScalar(b.size);
      // Keep the number facing the viewer, leaning with the movement.
      b.mesh.lookAt(camera.position);
      b.mesh.rotateZ(-b.velocity.x * 0.02);

      b.flash = Math.max(0, b.flash - dt * 1.1);
      b.mesh.material.emissive.set(RED).multiplyScalar(b.flash * 0.7);
      b.ring.visible = b.locked;
      b.ring.position.copy(b.mesh.position);
      b.ring.lookAt(camera.position);
      b.ring.rotateZ(Math.PI * 0.7);

      along.subVectors(b.mesh.position, b.home);
      const stretch = along.length();
      b.cord.visible = b.locked && stretch > 0.25;
      if (b.cord.visible) {
        b.cord.position.copy(b.home).addScaledVector(along, 0.5);
        b.cord.quaternion.setFromUnitVectors(up, along.normalize());
        b.cord.scale.y = stretch;
      }
    });
    renderer.render(scene, camera);
  });

  return {
    element,
    set,
    dispose() {
      renderer.setAnimationLoop(null);
      resize.disconnect();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
