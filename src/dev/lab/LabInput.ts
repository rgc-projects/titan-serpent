import type { LabSession } from './LabSession';
import type { LabTabId } from './scenarios/types';

export interface LabInputHooks {
  onClose: () => void;
  onToggleZen: () => void;
  onSelectTab: (tab: LabTabId) => void;
}

export class LabInput {
  private dragging = false;
  private steering = false;
  private activePointerId: number | null = null;
  private pendingWorldTap: { x: number; y: number } | null = null;
  private readonly keys = new Set<string>();
  private keyTickId = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly session: LabSession,
    private readonly hooks: LabInputHooks,
  ) {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerCancel);
    this.canvas.addEventListener('lostpointercapture', this.onPointerCancel);
    window.addEventListener('blur', this.resetInput);
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    this.keyTickId = window.setInterval(this.syncKeyboardSteer, 32);
  }

  dispose(): void {
    this.resetInput();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('lostpointercapture', this.onPointerCancel);
    window.removeEventListener('blur', this.resetInput);
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.clearInterval(this.keyTickId);
  }

  private readonly resetInput = (): void => {
    const e = this.session.engine;
    if (this.dragging) {
      e.cancelDrag();
      this.dragging = false;
    }
    if (this.steering) {
      this.steering = false;
      e.endTouchJoystick(true);
    }
    this.activePointerId = null;
    this.pendingWorldTap = null;
    this.keys.clear();
    this.keyboardSteering = false;
    e.setSteeringInput({ steerTarget: null, steerDir: null });
  };

  private logicalPoint(event: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const e = this.session.engine;
    return {
      x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * e.viewWidth,
      y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * e.viewHeight,
    };
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!event.isPrimary || this.activePointerId !== null || this.dragging || this.steering) return;
    this.session.sound.unlock();
    const e = this.session.engine;
    const pt = this.logicalPoint(event);
    if (this.session.prefs.overlays.hud) {
      const uiAct = this.session.overlay.hitTest(pt.x, pt.y);
      if (uiAct) {
        if (uiAct === 'quick_dock') {
          if (!e.startQuickDockAll() && e.airdrops[0]) e.tapAirdrop(e.airdrops[0].id);
        } else if (uiAct === 'boost') {
          e.activateBoost();
        } else if (uiAct === 'toggle_control') {
          this.session.toggleControlMode();
        } else if (uiAct === 'toggle_mute') {
          this.session.setMuted(!this.session.prefs.muted);
        } else if (uiAct === 'pause') {
          this.resetInput();
          this.session.togglePause();
        } else if (uiAct === 'open_recipes') {
          this.session.overlay.modal = this.session.overlay.modal === 'recipes' ? 'none' : 'recipes';
        } else if (uiAct === 'close_modal') {
          this.session.overlay.modal = 'none';
        }
        this.session.renderFrame();
        return;
      }
      if (this.session.overlay.modal !== 'none') {
        this.session.overlay.modal = 'none';
        this.session.renderFrame();
        return;
      }
    }
    const world = e.screenToWorld(pt.x, pt.y);

    const drop = e.findAirdropAt(world.x, world.y);
    if (drop && e.beginDragFromAirdrop(drop.id, pt.x, pt.y)) {
      this.dragging = true;
      this.activePointerId = event.pointerId;
      e.updateDrag(pt.x, pt.y);
      this.canvas.setPointerCapture(event.pointerId);
      this.session.renderFrame();
      return;
    }

    const steerPriority = e.shouldPrioritizeJoystickAt(pt.x, pt.y);
    if (!steerPriority) {
      const segHit = e.serpent.findSegmentAt(world.x, world.y, 34 / e.cameraZoom);
      if (segHit) {
        this.session.selectedSegmentId = segHit.segment.id;
        if (e.beginDragFromSegment(segHit.segment.id, pt.x, pt.y)) {
          this.dragging = true;
          this.activePointerId = event.pointerId;
          e.updateDrag(pt.x, pt.y);
          this.canvas.setPointerCapture(event.pointerId);
          this.session.renderFrame();
          return;
        }
      }
      this.pendingWorldTap = { x: world.x, y: world.y };
    } else {
      this.pendingWorldTap = null;
    }

    this.steering = true;
    this.activePointerId = event.pointerId;
    this.keyboardSteering = false;
    e.beginTouchJoystick(pt.x, pt.y);
    this.canvas.setPointerCapture(event.pointerId);
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.activePointerId !== null ? event.pointerId !== this.activePointerId : !event.isPrimary) return;
    const e = this.session.engine;
    const pt = this.logicalPoint(event);
    if (this.dragging) {
      e.updateDrag(pt.x, pt.y);
      this.session.renderFrame();
    } else if (this.steering) {
      e.updateTouchJoystick(pt.x, pt.y);
      this.session.renderFrame();
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (this.activePointerId !== null ? event.pointerId !== this.activePointerId : !event.isPrimary) return;
    this.activePointerId = null;
    const e = this.session.engine;
    if (this.dragging) {
      this.pendingWorldTap = null;
      const pt = this.logicalPoint(event);
      e.updateDrag(pt.x, pt.y);
      e.endDrag();
      this.dragging = false;
      this.session.renderFrame();
    }
    if (this.steering) {
      const shouldTap = this.pendingWorldTap !== null && !e.touchJoystick.everEngaged;
      const tapWorld = this.pendingWorldTap;
      this.steering = false;
      this.pendingWorldTap = null;
      e.endTouchJoystick(false);
      if (shouldTap && tapWorld && !this.session.clock.paused) {
        e.handleWorldTap(tapWorld.x, tapWorld.y);
      }
      this.session.renderFrame();
    } else {
      this.pendingWorldTap = null;
    }
  };

  private readonly onPointerCancel = (event?: PointerEvent): void => {
    if (event && this.activePointerId !== null && event.pointerId !== this.activePointerId) return;
    this.activePointerId = null;
    this.pendingWorldTap = null;
    const e = this.session.engine;
    if (this.dragging) {
      e.cancelDrag();
      this.dragging = false;
      this.session.renderFrame();
    }
    if (this.steering) {
      this.steering = false;
      e.endTouchJoystick(true);
      this.session.renderFrame();
    }
  };

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.isComposing) return;
    if (event.code === 'F9') return; // Handled by outer toggle

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (this.session.engine.drag?.active) {
        this.session.engine.cancelDrag();
        this.dragging = false;
        this.session.renderFrame();
      } else {
        this.hooks.onClose();
      }
      return;
    }

    if (this.isTypingTarget(event.target)) return;

    // Prevent main game shortcuts from seeing Lab keys!
    event.stopImmediatePropagation();
    const k = event.key.toLowerCase();
    this.keys.add(k);

    if (event.code === 'Space') { event.preventDefault(); this.resetInput(); this.session.togglePause(); return; }
    if (event.key === '.') { event.preventDefault(); this.session.stepOneTick(); return; }
    if (k === 'r' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const nextSeed = event.shiftKey ? Math.floor(Math.random() * 9000 + 100) : this.session.scenario.seed;
      this.session.loadScenario(this.session.scenario, nextSeed);
      return;
    }
    if (k === 'h') { this.session.toggleOverlay('combat'); return; }
    if (k === 'g') { this.session.toggleOverlay('magnet'); this.session.toggleOverlay('spine'); return; }
    if (k === 'b') { this.session.spawnBoss(); return; }
    if (k === 'o') {
      event.preventDefault();
      this.session.triggerOrbital(event.shiftKey ? 'barrage' : 'single', 3);
      return;
    }
    if (k === 'q') {
      event.preventDefault();
      if (!this.session.engine.startQuickDockAll() && this.session.engine.airdrops[0]) {
        this.session.engine.tapAirdrop(this.session.engine.airdrops[0].id);
      }
      this.session.renderFrame();
      return;
    }
    if (k === 'e') {
      event.preventDefault();
      this.session.engine.activateBoost();
      this.session.renderFrame();
      return;
    }
    if (k === 'f') { this.hooks.onToggleZen(); return; }
    if ((event.ctrlKey || event.metaKey) && k === 'z') { event.preventDefault(); this.session.undoChain(); return; }
    if ((event.key === 'Delete' || event.key === 'Backspace') && this.session.selectedSegmentId !== null) {
      event.preventDefault();
      this.session.removeSegmentById(this.session.selectedSegmentId);
      return;
    }
    const tabMap: Record<string, LabTabId> = { '1': 'serpent', '2': 'forge', '3': 'battlefield', '4': 'audio' };
    if (tabMap[event.key]) this.hooks.onSelectTab(tabMap[event.key]);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.key.toLowerCase());
  };

  private keyboardSteering = false;

  private readonly syncKeyboardSteer = (): void => {
    const e = this.session.engine;
    if (this.session.clock.paused) {
      if (this.keyboardSteering) {
        this.keyboardSteering = false;
        e.setSteeringInput({ steerTarget: null, steerDir: null });
      }
      return;
    }
    const x = (this.keys.has('d') || this.keys.has('arrowright') ? 1 : 0) - (this.keys.has('a') || this.keys.has('arrowleft') ? 1 : 0);
    const y = (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0) - (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0);
    if (x !== 0 || y !== 0) {
      this.keyboardSteering = true;
      e.setControlMode('manual');
      const len = Math.hypot(x, y) || 1;
      e.setSteeringInput({ steerTarget: null, steerDir: { x: x / len, y: y / len } });
    } else if (this.keyboardSteering) {
      this.keyboardSteering = false;
      const joy = e.touchJoystick;
      e.setSteeringInput({
        steerTarget: null,
        steerDir: this.steering && joy.active && joy.engaged && joy.magnitude > 0
          ? { x: joy.dirX, y: joy.dirY }
          : null,
      });
    }
  };
}
