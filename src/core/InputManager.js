// Keyboard + mouse state with per-frame edge detection.
// "Just pressed" flags are NOT consumed on read; they are cleared by resetFrame()
// at the end of every frame so multiple systems can query the same edge.
export class InputManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = {};
    this.justPressed = {};
    this.mouseButtons = {};
    this.mouseJustPressed = {};
    this.mouseDelta = { x: 0, y: 0 };
    this.wheelDelta = 0;
    this.isPointerLocked = false;
    this.enabled = true;
    this.isTouchMode = false;
    this.virtualKeys = {};
    this.virtualMouseButtons = {};
    this.moveAxis = { x: 0, y: 0 };
    this.steerAxis = 0;

    this.initEventListeners();
  }

  initEventListeners() {
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.justPressed[e.code] = true;
      this.keys[e.code] = true;
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });
    window.addEventListener('blur', () => {
      this.keys = {};
      this.justPressed = {};
      this.mouseButtons = {};
      this.mouseJustPressed = {};
      this.clearVirtualInputs();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.keys = {};
        this.justPressed = {};
        this.mouseButtons = {};
        this.mouseJustPressed = {};
        this.clearVirtualInputs();
      }
    });

    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.canvas;
      if (!this.isPointerLocked) {
        this.keys = {};
        this.mouseButtons = {};
        this.mouseJustPressed = {};
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.isPointerLocked) {
        this.mouseDelta.x += e.movementX || 0;
        this.mouseDelta.y += e.movementY || 0;
      }
    });
    window.addEventListener('mousedown', (e) => {
      if (!this.isPointerLocked) return;
      if (!this.mouseButtons[e.button]) this.mouseJustPressed[e.button] = true;
      this.mouseButtons[e.button] = true;
    });
    window.addEventListener('mouseup', (e) => {
      this.mouseButtons[e.button] = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => {
      this.wheelDelta += Math.sign(e.deltaY);
    }, { passive: true });
  }

  setTouchMode(enabled) {
    this.isTouchMode = !!enabled;
    if (this.isTouchMode) {
      this.exitPointerLock();
    } else {
      this.clearVirtualInputs();
    }
  }

  setVirtualKey(code, down) {
    const isDown = !!down;
    if (isDown && !this.virtualKeys[code] && !this.keys[code]) {
      this.justPressed[code] = true;
    }
    this.virtualKeys[code] = isDown;
  }

  tapVirtualKey(code) {
    this.justPressed[code] = true;
  }

  setVirtualMouseButton(button, down) {
    const isDown = !!down;
    if (isDown && !this.virtualMouseButtons[button] && !this.mouseButtons[button]) {
      this.mouseJustPressed[button] = true;
    }
    this.virtualMouseButtons[button] = isDown;
  }

  setMoveAxis(x, y) {
    this.moveAxis.x = Math.max(-1, Math.min(1, x || 0));
    this.moveAxis.y = Math.max(-1, Math.min(1, y || 0));
  }

  setSteerAxis(val) {
    this.steerAxis = Math.max(-1, Math.min(1, val || 0));
  }

  addLookDelta(dx, dy) {
    this.mouseDelta.x += dx || 0;
    this.mouseDelta.y += dy || 0;
  }

  addWheelDelta(delta) {
    if (delta) this.wheelDelta += Math.sign(delta);
  }

  clearVirtualInputs() {
    this.virtualKeys = {};
    this.virtualMouseButtons = {};
    this.moveAxis.x = 0;
    this.moveAxis.y = 0;
    this.steerAxis = 0;
  }

  requestPointerLock() {
    if (this.isTouchMode) return;
    const p = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  }

  exitPointerLock() {
    if (document.exitPointerLock) document.exitPointerLock();
  }

  isKeyDown(code) {
    return !!(this.keys[code] || this.virtualKeys[code]);
  }

  wasKeyJustPressed(code) {
    return !!this.justPressed[code];
  }

  isMouseButtonDown(button) {
    return !!(this.mouseButtons[button] || this.virtualMouseButtons[button]);
  }

  wasMouseJustPressed(button) {
    return !!this.mouseJustPressed[button];
  }

  consumeMouseDelta() {
    const d = { x: this.mouseDelta.x, y: this.mouseDelta.y };
    this.mouseDelta.x = 0;
    this.mouseDelta.y = 0;
    return d;
  }

  consumeWheelDelta() {
    const w = this.wheelDelta;
    this.wheelDelta = 0;
    return w;
  }

  resetFrame() {
    this.justPressed = {};
    this.mouseJustPressed = {};
  }
}
