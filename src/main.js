import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { AudioEngine } from './audio.js';
import { Player } from './player.js';
import { World } from './world.js';
import { Monster } from './monster.js';
import { MazeWorld, MAZE } from './maze.js';
import { HalfZombie } from './half-zombie.js';
import { UI } from './ui.js';
import {
  clamp, damp, dampAngle, formatTime,
} from './utils.js';
import {
  DOOR_POSITION, EYE_HEIGHT, GAME_TITLE, LEVEL_NAME, POOL_HALF_L, POOL_HALF_W, START_POSITION,
} from './config.js';

const STATE = {
  LOADING: 'loading',
  MENU: 'menu',
  PLAYING: 'playing',
  PAUSED: 'paused',
  HELP: 'help',
  KEYPAD: 'keypad',
  GRABBED: 'grabbed',
  WINNING: 'winning',
  WON: 'won',
  LOST: 'lost',
};

function nextFrame() {
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function emptyInput() {
  return {
    forward: false,
    back: false,
    left: false,
    right: false,
    sprint: false,
    jumpPressed: false,
    jumpHeld: false,
  };
}

class Game {
  constructor() {
    this.state = STATE.LOADING;
    this.debug = new URLSearchParams(window.location.search).get('debug') === '1';
    this.lowQuality = new URLSearchParams(window.location.search).get('quality') === 'low'
      || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    this.canvas = document.getElementById('game-canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.lowQuality,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.lowQuality ? 1 : 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = !this.lowQuality;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(0x06100e, 1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.055, 1000);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.clock = new THREE.Clock(false);
    this.menuClock = 0;
    this.input = emptyInput();
    this.muted = false;
    this.charging = false;
    this.charge = 0;
    this.dragging = false;
    this.lastPlatformIndex = -1;
    this.keypadEntered = '';
    this.helpReturn = null;
    this.runId = 0;
    this.timeouts = new Set();
    this.keypadEnteredAt = 0;
    this.winElapsed = 0;
    this.winKeypadHidden = false;
    this.ui = new UI(this);
    this.audio = new AudioEngine();
    this.world = null;
    this.player = null;
    this.monster = null;
    this.mazeWorld = null;
    this.mazeMonster = null;
    this.level1World = null;
    this.level1Monster = null;
    this.levelId = 1;
    this.hidingCabinet = null;
    this.mazeDeathStarted = false;
    this.mazeWinElapsed = 0;
    this.mazeWinStarted = false;
    this.exitUnlockedAnnounced = false;
    this.mazeNoiseCooldown = 0;
    this.composer = null;
    this.bloomPass = null;
    this.stats = this.makeStats();
    this.hudTimer = 0;
    this.eyeTarget = new THREE.Vector3();
    this.menuTime = 0;
    this.bindEvents();
    this.init();
  }

  makeStats() {
    return {
      elapsed: 0,
      falls: 0,
      stonesThrown: 0,
      stonesPicked: 0,
      maxPlatform: -1,
      collected: 0,
      wrongAttempts: 0,
      code: '',
      started: false,
    };
  }

  makeMazeStats() {
    return {
      elapsed: 0,
      gates: 0,
      hides: 0,
      starts: 1,
      monsterDead: false,
      waterDepth: MAZE.INITIAL_DEPTH,
    };
  }

  setTimer(callback, delay) {
    const id = window.setTimeout(() => {
      this.timeouts.delete(id);
      callback();
    }, delay);
    this.timeouts.add(id);
    return id;
  }

  clearTimers() {
    for (const id of this.timeouts) window.clearTimeout(id);
    this.timeouts.clear();
  }

  async init() {
    try {
      this.ui.setLoading(8, '读取池底回声...');
      await nextFrame();
      this.ui.setLoading(22, '拼接白色马赛克...');
      this.world = new World(this.scene, this.renderer, this.audio);
      await nextFrame();
      this.ui.setLoading(49, '注水至 1.50 m...');
      this.player = new Player(this.camera, this.world, this.audio, this.scene, {
        onSplash: power => this.handleSplash(power),
        onClimb: type => this.handleClimb(type),
        onLand: (surface, impact) => this.handleLand(surface, impact),
        onJump: () => this.handleJump(),
        onWaterKick: () => this.handleWaterKick(),
        onMazeStep: info => this.handleMazeStep(info),
      });
      await nextFrame();
      this.ui.setLoading(67, '唤醒南瓜头...');
      this.monster = new Monster(this.scene, this.world, this.audio);
      this.monster.onGrabStart = () => this.handleGrabStart();
      this.monster.onCaught = () => this.handleCaught();
      this.world.onStoneImpact = info => this.handleStoneImpact(info);
      this.level1World = this.world;
      this.level1Monster = this.monster;
      this.ui.setLoading(78, '注入第二区迷宫...');
      await nextFrame();
      this.mazeWorld = new MazeWorld(this.audio);
      this.mazeMonster = new HalfZombie(this.mazeWorld, this.audio);
      this.mazeMonster.onGrabStart = () => this.handleGrabStart();
      this.mazeMonster.onCaught = () => this.handleCaught();
      this.mazeMonster.onDeathComplete = () => this.handleMazeMonsterDeath();
      this.ui.setLoading(88, '接通五道水闸...');
      await nextFrame();
      this.setupComposer();
      this.ui.setMuted(this.muted);
      this.monster.setActive(false);
      this.player.setEnabled(false);
      this.enterMenuCamera(true);
      this.ui.setLoading(100, '门在另一头。');
      await nextFrame();
      this.renderer.render(this.scene, this.camera);
      this.ui.hideLoading();
      this.ui.showMenu();
      this.ui.selectLevel(1, { silent: true });
      this.state = STATE.MENU;
      this.clock.start();
      this.bindPointerLock();
      this.resize();
      if (this.debug) {
        window.__waterGame = this;
        window.__THREE = THREE;
      }
      this.ready = true;
      this.animate();
    } catch (error) {
      console.error(error);
      this.ui.setLoading(100, `装载失败：${error.message}`);
      this.ui.el.loading_status.style.color = '#ff6b4a';
      if (this.debug) window.__waterGameError = error;
    }
  }

  setupComposer() {
    if (this.lowQuality) return;
    try {
      this.composer = new EffectComposer(this.renderer);
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(window.innerWidth, window.innerHeight);
      this.renderPass = new RenderPass(this.scene, this.camera);
      this.composer.addPass(this.renderPass);
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        0.48,
        0.62,
        0.78,
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    } catch (error) {
      console.warn('Post-processing unavailable, falling back to direct render.', error);
      this.composer = null;
    }
  }

  bindEvents() {
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('keydown', event => this.handleKeyDown(event));
    window.addEventListener('keyup', event => this.handleKeyUp(event));
    window.addEventListener('blur', () => {
      // Pointer-lock loss handles pause. Blur without lock should not interrupt a menu.
      if (this.state === STATE.PLAYING && document.pointerLockElement !== this.canvas) {
        this.pauseGame();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === STATE.PLAYING) this.pauseGame();
    });
    document.addEventListener('mousemove', event => {
      if (this.state !== STATE.PLAYING) return;
      if (document.pointerLockElement === this.canvas || this.dragging) {
        this.player?.handleMouseMovement(event.movementX || 0, event.movementY || 0);
      }
    });
    this.canvas.addEventListener('mousedown', event => {
      if (event.button !== 0) return;
      if (this.state !== STATE.PLAYING) return;
      if (document.pointerLockElement === this.canvas) {
        if (this.levelId === 1) this.beginCharge();
      } else {
        this.dragging = true;
        this.requestPointerLock();
      }
    });
    window.addEventListener('mouseup', event => {
      if (event.button !== 0) return;
      this.dragging = false;
      if (this.state !== STATE.PLAYING) return;
      if (this.charging) this.releaseCharge();
    });
    this.canvas.addEventListener('contextmenu', event => event.preventDefault());
    this.canvas.addEventListener('click', () => {
      if (this.state === STATE.PLAYING && document.pointerLockElement !== this.canvas) {
        this.requestPointerLock();
      }
    });
    window.addEventListener('focus', () => {
      if (this.state === STATE.PLAYING && document.pointerLockElement !== this.canvas) {
        this.ui.showPointerHint(true);
      }
    });
  }

  bindPointerLock() {
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (locked) {
        this.ui.showPointerHint(false);
      } else if (this.state === STATE.PLAYING) {
        this.pauseGame();
      }
    });
    document.addEventListener('pointerlockerror', () => {
      if (this.state === STATE.PLAYING) {
        this.ui.setPointerHintText('鼠标锁定失败 · 按住左键拖动视角');
        this.ui.showPointerHint(true);
      }
    });
  }

  requestPointerLock() {
    if (!this.canvas.requestPointerLock) {
      this.ui.setPointerHintText('此浏览器不支持鼠标锁定 · 按住左键拖动视角');
      this.ui.showPointerHint(true);
      return;
    }
    this.ui.showPointerHint(true);
    const promise = this.canvas.requestPointerLock();
    if (promise && promise.catch) {
      promise.catch(() => {
        if (this.state === STATE.PLAYING) {
          this.ui.setPointerHintText('点击画面锁定鼠标 · 或按住左键拖动视角');
          this.ui.showPointerHint(true);
        }
      });
    }
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.lowQuality ? 1 : 1.5));
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(width, height);
      if (this.bloomPass) this.bloomPass.resolution.set(width, height);
    }
  }

  enterMenuCamera(immediate = false) {
    this.player?.setEnabled(false);
    this.player?.snapCamera(0);
    this.camera.fov = 57;
    this.camera.updateProjectionMatrix();
    this.menuTime = 0;
    if (immediate) this.updateMenuCamera(0);
  }

  updateMenuCamera(dt) {
    this.menuTime += dt;
    const t = this.menuTime;
    const x = 15.2 + Math.sin(t * 0.043) * 1.25;
    const y = 3.45 + Math.sin(t * 0.14) * 0.11;
    const z = 63.0 - Math.sin(t * 0.05) * 1.35;
    this.camera.position.set(x, y, z);
    this.camera.fov = 57;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(-3.0 + Math.sin(t * 0.027) * 1.2, 0.25, -23.0);
  }

  clearInput() {
    this.input = emptyInput();
    this.cancelCharge();
  }

  activateLevelScene(level) {
    const targetScene = level === 2 ? this.mazeWorld.scene : this.level1World.scene;
    if (this.scene !== targetScene) {
      this.scene.remove(this.camera);
      targetScene.add(this.camera);
      this.scene = targetScene;
      if (this.renderPass) this.renderPass.scene = targetScene;
    }
    this.world = level === 2 ? this.mazeWorld : this.level1World;
    this.monster = level === 2 ? this.mazeMonster : this.level1Monster;
    this.player.world = this.world;
    this.levelId = level;
    this.ui.levelMode = level;
    this.ui.selectedLevel = level;
  }

  leaveCabinetIfHiding(admin = false) {
    if (!this.hidingCabinet) return;
    const cabinet = this.hidingCabinet;
    this.hidingCabinet = null;
    this.mazeMonster?.onPlayerRevealed?.();
    this.ui.hideHideOverlay();
    this.ui.setPrompt(null);
    this.player.position.set(cabinet.exitPosition.x, this.mazeWorld.floorY, cabinet.exitPosition.z);
    this.player.yaw = cabinet.lookYaw;
    this.player.pitch = -0.03;
    this.player.enabled = !admin;
    this.player.snapCamera(0);
    if (!admin) this.audio.lockerOpen();
  }

  startRun() {
    this.startLevel(this.ui.selectedLevel || 1);
  }

  startLevel(level = 1) {
    if (!this.player || this.state === STATE.LOADING) return;
    if (this.state === STATE.PLAYING || this.state === STATE.KEYPAD || this.state === STATE.WINNING || this.state === STATE.GRABBED) return;
    const nextLevel = level === 2 ? 2 : 1;
    this.clearTimers();
    this.runId += 1;
    this.audio.start().catch(() => {});
    this.ui.hideLoading();
    this.leaveCabinetIfHiding(true);
    this.clearInput();
    this.cancelCharge();
    this.hidingCabinet = null;
    this.mazeDeathStarted = false;
    this.exitUnlockedAnnounced = false;
    this.mazeWinStarted = false;
    this.mazeWinElapsed = 0;
    this.mazeNoiseCooldown = 0;
    this.hudTimer = 0;
    this.ui.hideLoading();
    this.ui.enterGame(nextLevel);
    this.ui.hidePause();
    this.ui.hideHelp();
    this.ui.hideEndScreens();
    this.ui.clearToast();
    this.ui.selectLevel(nextLevel, { silent: true });
    this.activateLevelScene(nextLevel);
    if (nextLevel === 2) {
      this.level1Monster.setActive(false);
      this.player.resetForMaze(this.mazeWorld.startSpawn, this.mazeWorld.floorY);
      this.player.setEnabled(true);
      this.mazeWorld.reset();
      this.mazeMonster.reset();
      this.mazeMonster.setActive(true);
      this.mazeMonster.onPlayerRevealed?.();
      this.stats = this.makeMazeStats();
      this.state = STATE.PLAYING;
      this.camera.fov = 72;
      this.camera.updateProjectionMatrix();
      this.player.snapCamera(0);
      this.ui.resetGateSlots();
      this.ui.setHudLevel(2);
      this.ui.startChapterIntro(2);
      this.ui.showPointerHint(true);
      this.clock.getDelta();
      this.documentBlur();
      this.requestPointerLock();
      this.pushMazeHud(true);
      const run = this.runId;
      this.setTimer(() => {
        if (run !== this.runId || this.state !== STATE.PLAYING) return;
        this.ui.showToast('找到五道水闸', '每开一道，水位就下降一截。开闸后，先找柜子。', 'safe', 3800);
      }, 2900);
      return;
    }
    this.mazeMonster.setActive(false);
    this.player.reset();
    this.player.setEnabled(true);
    this.level1Monster.reset();
    this.level1Monster.setActive(true);
    this.level1World.prepareLevel();
    this.stats = this.makeStats();
    this.stats.code = this.level1World.code;
    this.lastPlatformIndex = -1;
    this.keypadEntered = '';
    this.charging = false;
    this.charge = 0;
    this.state = STATE.PLAYING;
    this.ui.updateCodeSlots(this.level1World.codeSlots);
    this.ui.setPrompt(null);
    this.ui.setHudLevel(1);
    this.ui.startChapterIntro(1);
    this.hudTimer = 0;
    this.ui.showPointerHint(true);
    this.setWaterFromPlayer();
    this.camera.fov = 72;
    this.camera.updateProjectionMatrix();
    this.player.snapCamera(0);
    this.clearInput();
    this.clock.getDelta();
    this.documentBlur();
    this.requestPointerLock();
    this.pushHud(true);
    const run = this.runId;
    this.setTimer(() => {
      if (run !== this.runId || this.state !== STATE.PLAYING) return;
      this.ui.showToast('四个数字藏在平台上', '沿橙色光走。记住它们，别掉进水里。', 'safe', 3300);
    }, 2900);
  }

  restartRun() {
    if (!this.player) return;
    this.clearTimers();
    this.ui.hideEndScreens();
    this.ui.hidePause();
    this.ui.hideKeypad();
    this.ui.hideHelp();
    this.startLevel(this.levelId);
  }

  backToMenu() {
    if (!this.player) return;
    this.clearTimers();
    this.leaveCabinetIfHiding(true);
    this.cancelCharge();
    this.clearInput();
    this.state = STATE.MENU;
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.level1Monster?.setActive(false);
    this.mazeMonster?.setActive(false);
    // The title screen uses the level-one pool as its backdrop.
    this.activateLevelScene(1);
    this.player.setEnabled(false);
    this.world = this.level1World;
    this.monster = this.level1Monster;
    this.levelId = 1;
    this.ui.levelMode = 1;
    this.ui.selectedLevel = 1;
    this.ui.closeAllOverlays();
    this.ui.showMenu();
    this.ui.showPointerHint(false);
    this.ui.setPrompt(null);
    this.ui.clearToast();
    this.ui.el.danger_vignette.style.opacity = '0';
    this.enterMenuCamera(false);
    this.clock.getDelta();
  }

  pauseGame(fromIntent = false) {
    if (this.state !== STATE.PLAYING) return;
    this.state = STATE.PAUSED;
    this.player.setEnabled(false);
    this.monster.setActive(false);
    this.clearInput();
    this.ui.setPrompt(null);
    this.ui.showPointerHint(false);
    this.ui.showPause(
      this.levelId === 2
        ? { time: this.stats.elapsed, gates: this.mazeWorld.openedGateCount, hides: this.stats.hides }
        : { time: this.stats.elapsed, collected: this.world.collectedDigits.size, falls: this.stats.falls },
      this.levelId,
    );
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.documentBlur();
  }

  resumeGame() {
    if (this.state !== STATE.PAUSED) return;
    this.ui.hidePause();
    this.state = STATE.PLAYING;
    this.player.setEnabled(true);
    this.monster.setActive(true);
    this.clearInput();
    this.clock.getDelta();
    this.documentBlur();
    this.requestPointerLock();
  }

  openHelp() {
    if (!this.player) return;
    if (this.state === STATE.MENU) {
      if (this.ui.isHelpOpen()) this.ui.hideHelp();
      else {
        this.ui.setHelpLevel(this.ui.selectedLevel);
        this.ui.showHelp();
      }
      return;
    }
    if (this.state !== STATE.PLAYING) return;
    this.state = STATE.HELP;
    this.player.setEnabled(false);
    this.monster.setActive(false);
    this.clearInput();
    this.ui.setPrompt(null);
    this.ui.showPointerHint(false);
    this.ui.setHelpLevel(this.levelId);
    this.ui.showHelp();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.documentBlur();
  }

  closeHelp() {
    this.ui.hideHelp();
    if (this.state !== STATE.HELP) return;
    this.state = STATE.PLAYING;
    this.ui.hideHelp();
    this.player.setEnabled(true);
    this.monster.setActive(true);
    this.clearInput();
    this.clock.getDelta();
    this.documentBlur();
    this.requestPointerLock();
  }

  openKeypad() {
    if (this.levelId !== 1) return;
    if (this.state !== STATE.PLAYING) return;
    if (!this.world.isNearKeypad(this.player.position, 3.75)) return;
    this.state = STATE.KEYPAD;
    this.player.setEnabled(false);
    this.monster.setActive(false);
    this.clearInput();
    this.ui.setPrompt(null);
    this.ui.showPointerHint(false);
    this.keypadEntered = '';
    const known = this.world.codeSlots.map(slot => (slot.collected ? slot.digit : null));
    this.ui.showKeypad(known);
    const allKnown = known.every(value => value !== null);
    this.ui.updateKeypad('', known, allKnown);
    this.world.setKeypadDisplay('', 'LOCKED');
    this.audio.keypadOpen();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.documentBlur();
  }

  closeKeypad() {
    if (this.state !== STATE.KEYPAD) return;
    this.ui.hideKeypad();
    this.state = STATE.PLAYING;
    this.player.setEnabled(true);
    this.monster.setActive(true);
    this.clearInput();
    this.world.setKeypadDisplay(this.keypadEntered, 'LOCKED');
    this.clock.getDelta();
    this.documentBlur();
    this.requestPointerLock();
  }

  keypadInput(key) {
    if (this.levelId !== 1 || this.state !== STATE.KEYPAD) return;
    if (this.ui.keypadLocked) return;
    if (/^[0-9]$/.test(key)) {
      if (this.keypadEntered.length >= 4) return;
      this.keypadEntered += key;
      this.audio.keyPress();
    } else if (key === 'clear') {
      this.keypadEntered = '';
      this.audio.keyPress();
    } else if (key === 'enter') {
      this.submitKeypad();
      return;
    } else if (key === 'backspace') {
      this.keypadEntered = this.keypadEntered.slice(0, -1);
      this.audio.keyPress();
    } else {
      return;
    }
    const known = this.world.codeSlots.map(slot => (slot.collected ? slot.digit : null));
    const allKnown = known.every(value => value !== null);
    this.ui.updateKeypad(this.keypadEntered, known, allKnown);
    this.world.setKeypadDisplay(this.keypadEntered, 'LOCKED');
  }

  submitKeypad() {
    if (this.state !== STATE.KEYPAD || this.ui.keypadLocked) return;
    if (this.keypadEntered.length < 4) {
      this.ui.keypadError('需要四位数字。');
      this.audio.keyError();
      return;
    }
    if (this.keypadEntered === this.world.code) {
      this.beginWin();
      return;
    }
    this.stats.wrongAttempts += 1;
    this.ui.keypadError('密码错误。警报声在池面上荡开，它听见了。');
    this.world.setKeypadDisplay('', 'LOCKED');
    this.keypadEntered = '';
    this.audio.keyError();
    this.audio.gateAlarm();
    this.monster.hearStone(new THREE.Vector3(0, 1.4, -56.8), false);
    this.ui.showDamageFlash();
  }

  beginWin() {
    if (this.state !== STATE.KEYPAD && this.state !== STATE.PLAYING) return;
    this.state = STATE.WINNING;
    this.winElapsed = 0;
    this.winKeypadHidden = false;
    this.ui.keypadSuccess(this.world.code);
    this.world.openGate();
    this.audio.win();
    this.player.setEnabled(false);
    this.monster.setActive(false);
    this.clearInput();
    this.ui.setPrompt(null);
    this.ui.showPointerHint(false);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  finishWin() {
    if (this.levelId !== 1) return;
    if (this.state !== STATE.WINNING) return;
    this.state = STATE.WON;
    this.ui.hideKeypad();
    this.ui.setPrompt(null);
    this.ui.showWin({
      time: this.stats.elapsed,
      falls: this.stats.falls,
      stonesThrown: this.stats.stonesThrown,
      collected: this.world.collectedDigits.size,
      code: this.world.code,
    });
    this.monster.setActive(false);
    this.player.setEnabled(false);
    this.ui.showPointerHint(false);
  }

  handleGrabStart() {
    if (this.state !== STATE.PLAYING) return;
    this.state = STATE.GRABBED;
    this.player.setEnabled(false);
    this.clearInput();
    this.ui.setPrompt(null);
    this.ui.showDamageFlash();
    this.ui.showPointerHint(false);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.documentBlur();
  }

  handleCaught() {
    if (this.state !== STATE.GRABBED) return;
    this.state = STATE.LOST;
    this.monster.setActive(false);
    this.ui.showLose(
      this.levelId === 2
        ? { time: this.stats.elapsed, gates: this.mazeWorld.openedGateCount, hides: this.stats.hides }
        : { time: this.stats.elapsed, falls: this.stats.falls, collected: this.world.collectedDigits.size },
      this.levelId,
    );
    this.ui.showPointerHint(false);
  }

  handleSplash(power) {
    if (this.state !== STATE.PLAYING && this.state !== STATE.HELP) return;
    this.stats.falls += 1;
    const position = new THREE.Vector3(this.player.position.x, -0.16, this.player.position.z);
    this.world.effects.splash(position, 1 + power * 0.7);
    this.ui.showDamageFlash();
    this.ui.showToast('落水了', '它听见水声了。靠近平台按 SPACE 爬上去。', 'danger', 3000);
    if (this.monster && this.state === STATE.PLAYING) this.monster.hearSplash(this.player);
    this.player.addShake(0.12);
  }

  handleClimb(type) {
    if (this.state !== STATE.PLAYING) return;
    this.ui.showToast(
      type === 'platform' ? '回到平台' : '爬上岸',
      type === 'platform' ? '它看不见你了。继续向前。' : '它在水里，别停下。',
      'safe',
      1800,
    );
  }

  handleLand(surface, impact) {
    if (this.state !== STATE.PLAYING) return;
    if (impact > 4.5) this.player.addShake(Math.min(0.12, impact * 0.012));
  }

  handleJump() {}

  handleWaterKick() {
    if (this.state !== STATE.PLAYING) return;
    if (!this.player.getMantlePrompt()) {
      this.ui.showToast('这里爬不上去', '靠近平台边缘，再按 SPACE。', '', 1200);
    }
  }

  handleStoneImpact(info) {
    if (this.levelId !== 1) return;
    if (this.state !== STATE.PLAYING && this.state !== STATE.KEYPAD) return;
    const distance = this.player.camera.position.distanceTo(info.position);
    this.audio.stoneLand(info.inWater, distance);
    if (this.state === STATE.PLAYING) {
      this.monster.hearStone(info.position, info.inWater);
      this.ui.showToast(
        info.inWater ? '石子落水' : '石子落地',
        '它朝那个声音去了。',
        'safe',
        1800,
      );
    }
    this.world.effects.glowPulse(info.position.clone().add(new THREE.Vector3(0, 0.35, 0)), 0xffbb72, 1.1, 0.9, 0.32);
  }

  getMazeTargetInfo() {
    if (!this.player || !this.mazeWorld) return null;
    const target = this.mazeWorld.getTargetForPlayer(this.player.position);
    if (!target) return null;
    const yaw = this.player.yaw;
    const dx = target.point.x - this.player.position.x;
    const dz = target.point.z - this.player.position.z;
    const dotRight = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
    const dotForward = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
    const angle = Math.atan2(dotRight, dotForward);
    const allOpen = this.mazeWorld.openedGateCount >= 5;
    return {
      distance: target.distance,
      angle,
      kind: allOpen ? 'exit' : 'gate',
      label: allOpen ? (this.mazeWorld.exitUnlocked ? '迷宫出口' : '出口 · 封锁中') : `最近的水闸 ${target.object.id}`,
    };
  }

  handleMazeStep(info) {
    if (this.levelId !== 2 || this.state !== STATE.PLAYING || this.hidingCabinet) return;
    if (this.mazeWorld.getWaterDepth() > 0.04) {
      this.mazeWorld.effects.ripple(
        new THREE.Vector3(info.x, this.mazeWorld.waterY, info.z),
        0.1,
        info.sprinting ? 0.9 : 0.5,
        0x9de9dc,
      );
    }
    if (info.sprinting) {
      this.mazeNoiseCooldown -= 0.55;
      if (this.mazeNoiseCooldown <= 0) {
        this.mazeNoiseCooldown = 0.85;
        this.mazeMonster.hearNoise(this.player.position, 0.9);
      }
    }
  }

  getMazeInteraction() {
    if (!this.player || !this.mazeWorld || this.state !== STATE.PLAYING) return null;
    if (this.hidingCabinet) return null;
    const pos = this.player.position;
    const hasLine = point => !this.mazeWorld.lineBlocked(
      { x: pos.x, z: pos.z },
      { x: point.x, z: point.z },
    );
    const exit = this.mazeWorld.getNearbyExit(pos, 3.0);
    if (exit && hasLine(exit.point)) {
      if (this.mazeWorld.exitUnlocked) {
        return { type: 'exit', target: exit, key: 'E', text: '离开迷宫', sub: '拿走属于你的胜利奖杯' };
      }
      const remaining = 5 - this.mazeWorld.openedGateCount;
      return {
        type: 'exit-locked',
        target: exit,
        key: 'E',
        text: '检查出口',
        sub: remaining > 0 ? `出口封锁 · 还差 ${remaining} 道水闸` : '出口封锁 · 它还在挣扎',
      };
    }
    let gate = this.mazeWorld.getNearestGate(pos, 3.0);
    if (gate && !hasLine(gate.point)) gate = null;
    let cabinet = this.mazeWorld.getNearestCabinet(pos, 2.25);
    if (cabinet && !hasLine(cabinet.interactPosition)) cabinet = null;
    if (gate && cabinet) {
      const gateDist = Math.hypot(pos.x - gate.point.x, pos.z - gate.point.z);
      const cabinetDist = Math.hypot(pos.x - cabinet.interactPosition.x, pos.z - cabinet.interactPosition.z);
      if (cabinetDist < gateDist) {
        return { type: 'cabinet', target: cabinet, key: 'E', text: `躲进 ${String(cabinet.id).padStart(2, '0')} 号柜`, sub: '柜子里，它看不见你' };
      }
    }
    if (gate) {
      return { type: 'gate', target: gate, key: 'E', text: `打开水闸 ${gate.id}`, sub: '水会变浅 · 它会听见' };
    }
    if (cabinet) {
      return { type: 'cabinet', target: cabinet, key: 'E', text: `躲进 ${String(cabinet.id).padStart(2, '0')} 号柜`, sub: '柜子里，它看不见你' };
    }
    return null;
  }

  interactMaze() {
    if (!this.player || this.state !== STATE.PLAYING) return;
    if (this.hidingCabinet) {
      this.exitCabinet();
      return;
    }
    const interaction = this.getMazeInteraction();
    if (!interaction) return;
    if (interaction.type === 'exit') {
      this.beginMazeWin();
    } else if (interaction.type === 'exit-locked') {
      const remaining = 5 - this.mazeWorld.openedGateCount;
      this.ui.showToast('出口封锁', remaining > 0 ? `还有 ${remaining} 道水闸没有打开。` : '等它彻底干涸。', 'danger', 2000);
    } else if (interaction.type === 'gate') {
      if (interaction.target) this.openMazeGate(interaction.target);
    } else if (interaction.type === 'cabinet') {
      if (interaction.target) this.enterCabinet(interaction.target);
    }
  }

  openMazeGate(gate) {
    if (!gate || gate.opened || this.state !== STATE.PLAYING) return;
    if (!this.mazeWorld.openGate(gate)) return;
    this.stats.gates = this.mazeWorld.openedGateCount;
    this.stats.waterDepth = this.mazeWorld.getWaterDepth();
    const dist = 0;
    this.audio.gateSluice(dist);
    this.player.addShake(0.1);
    this.mazeMonster.hearGate(gate);
    this.ui.updateGateSlots(this.mazeWorld.openedGateCount);
    if (this.mazeWorld.openedGateCount >= 5) {
      this.ui.showToast('五道水闸全部打开', '水位正在下降。它撑不住了。', 'safe', 3600);
      this.mazeWorld.allGatesOpen = true;
      if (!this.mazeDeathStarted) {
        this.mazeDeathStarted = true;
        this.mazeMonster.beginDeath();
      }
    } else {
      this.ui.showToast(
        `水闸 ${gate.id} 已开启`,
        `水位下降 · 还差 ${5 - this.mazeWorld.openedGateCount} 道 · 它听见了`,
        'digit',
        3200,
      );
    }
    this.pushMazeHud(true);
  }

  enterCabinet(cabinet) {
    if (!cabinet || this.hidingCabinet || this.state !== STATE.PLAYING) return;
    this.hidingCabinet = cabinet;
    this.stats.hides += 1;
    this.mazeNoiseCooldown = 0;
    this.input = emptyInput();
    this.player.position.y = this.mazeWorld.floorY;
    this.player.yaw = cabinet.lookYaw;
    this.player.pitch = -0.04;
    this.player.enabled = true;
    this.player.velocity.set(0, 0, 0);
    this.camera.position.copy(cabinet.hideCamera);
    this.camera.rotation.set(this.player.pitch, this.player.yaw, 0);
    this.camera.fov = 72;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    this.mazeMonster.onPlayerHidden(this.player, cabinet);
    this.audio.lockerClose();
    this.ui.showHideOverlay(cabinet.id);
    this.ui.setPrompt(null);
    this.pushMazeHud(true);
  }

  exitCabinet() {
    const cabinet = this.hidingCabinet;
    if (!cabinet) return;
    this.hidingCabinet = null;
    this.mazeMonster.onPlayerRevealed();
    this.player.position.set(cabinet.exitPosition.x, this.mazeWorld.floorY, cabinet.exitPosition.z);
    this.player.yaw = cabinet.lookYaw;
    this.player.pitch = -0.02;
    this.player.enabled = true;
    this.player.snapCamera(0);
    this.audio.lockerOpen();
    this.ui.hideHideOverlay();
    this.clearInput();
    this.pushMazeHud(true);
  }

  updateHiddenCamera(dt) {
    if (!this.hidingCabinet) return;
    const base = this.hidingCabinet.lookYaw;
    let delta = this.player.yaw - base;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (delta > 0.62) delta = 0.62;
    if (delta < -0.62) delta = -0.62;
    this.player.yaw = base + delta;
    this.player.pitch = clamp(this.player.pitch, -0.55, 0.4);
    const breathe = Math.sin(performance.now() * 0.0018) * 0.004;
    this.camera.position.set(
      this.hidingCabinet.hideCamera.x,
      this.hidingCabinet.hideCamera.y + breathe,
      this.hidingCabinet.hideCamera.z,
    );
    this.camera.rotation.set(this.player.pitch, this.player.yaw, 0);
    this.camera.fov = 72;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    this.audio.setListener(this.camera.position.x, this.camera.position.z, this.player.yaw);
  }

  handleMazeMonsterDeath() {
    if (this.levelId !== 2) return;
    this.stats.monsterDead = true;
    this.mazeWorld.finishDrain();
    this.stats.waterDepth = 0;
    this.mazeWorld.unlockExit();
    this.exitUnlockedAnnounced = true;
    this.audio.exitUnlock();
    if (this.state === STATE.PLAYING) {
      this.ui.showToast('它干涸了', '迷宫安静下来。找到绿色光柱下的出口。', 'safe', 3800);
      this.ui.updateGateSlots(5);
      this.pushMazeHud(true);
    }
  }

  beginMazeWin() {
    if (this.state !== STATE.PLAYING || !this.mazeWorld.exitUnlocked) return;
    this.state = STATE.WINNING;
    this.mazeWinStarted = true;
    this.mazeWinElapsed = 0;
    this.player.setEnabled(false);
    this.player.velocity.set(0, 0, 0);
    this.mazeMonster.setActive(false);
    this.clearInput();
    this.ui.setPrompt(null);
    this.ui.showPointerHint(false);
    this.mazeWorld.openExit();
    this.audio.trophyFanfare();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.documentBlur();
  }

  finishMazeWin() {
    if (this.state !== STATE.WINNING) return;
    this.state = STATE.WON;
    this.stats.gates = this.mazeWorld.openedGateCount;
    this.stats.waterDepth = this.mazeWorld.getWaterDepth();
    this.player.setEnabled(false);
    this.mazeMonster.setActive(false);
    this.ui.hideHideOverlay();
    this.ui.showMazeWin({
      time: this.stats.elapsed,
      gates: this.mazeWorld.openedGateCount,
      hides: this.stats.hides,
      depth: this.mazeWorld.getWaterDepth(),
    });
    this.ui.showPointerHint(false);
  }

  pushMazeHud(force = false) {
    if (!this.player || !this.mazeWorld || !this.mazeMonster) return;
    if (!force && !['playing', 'grabbed', 'paused'].includes(this.state)) return;
    const target = this.getMazeTargetInfo();
    const hideCabinet = this.hidingCabinet;
    const nearCabinet = hideCabinet ? hideCabinet.id : this.mazeWorld.getNearestCabinet(this.player.position, 2.25)?.id || 0;
    const hiding = Boolean(hideCabinet);
    this.ui.updateMazeHud({
      gatesOpened: this.mazeWorld.openedGateCount,
      waterDepth: this.mazeWorld.getWaterDepth(),
      monsterState: this.mazeMonster.state,
      monsterDistance: this.mazeMonster.getDistanceToPlayer(this.player),
      danger: this.mazeMonster.getDangerLevel(this.player),
      hiding,
      hidingCabinet: hideCabinet?.id || 0,
      target,
      monsterDead: this.mazeMonster.state === 'dead' || this.stats.monsterDead,
      sprinting: !hiding && this.input.sprint && this.player.velocity.lengthSq() > 0.5,
      nearCabinet,
      cabinetCount: this.mazeWorld.cabinets.length,
    });
  }

  updateMazePlaying(dt) {
    if (!this.player || !this.mazeWorld || !this.mazeMonster) return;
    this.stats.elapsed += dt;
    this.stats.waterDepth = this.mazeWorld.getWaterDepth();
    if (this.hidingCabinet) {
      this.updateHiddenCamera(dt);
      this.input.jumpPressed = false;
    } else {
      this.player.updateMaze(dt, this.input, this.mazeWorld);
      this.input.jumpPressed = false;
    }
    this.mazeMonster.update(dt, this.player, true, Boolean(this.hidingCabinet));
    this.mazeWorld.update(dt, this.player, this.camera);
    this.audio.update(dt, {
      danger: this.mazeMonster.getDangerLevel(this.player),
      inWater: false,
      moving: false,
      speed: 0,
    });
    this.ui.setWater(false);
    if (this.state === STATE.PLAYING) this.updatePrompt();
    else this.ui.setPrompt(null);
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.08;
      this.pushMazeHud();
    }
  }

  updateMazeWinning(dt) {
    if (!this.player || !this.mazeWorld) return;
    this.mazeWinElapsed += dt;
    this.mazeWorld.update(dt, this.player, this.camera);
    this.mazeMonster?.update(dt, this.player, false);
    const exitP = this.mazeWorld.exit.point;
    const eyeY = this.player.position.y + EYE_HEIGHT;
    const dx = exitP.x - this.player.position.x;
    const dz = exitP.z - this.player.position.z;
    const targetYaw = Math.atan2(-dx, -dz);
    const targetPitch = Math.atan2(exitP.y - eyeY, Math.max(1, Math.hypot(dx, dz)));
    this.player.yaw = dampAngle(this.player.yaw, targetYaw, 2.4, dt);
    this.player.pitch = damp(this.player.pitch, targetPitch, 2.4, dt);
    this.player.updateCamera(dt, { speed: 0, moving: false });
    this.player.addShake(0.01);
    if (this.mazeWinElapsed >= 2.8) {
      this.finishMazeWin();
    }
  }

  beginCharge() {
    if (this.levelId !== 1) return;
    if (this.state !== STATE.PLAYING || this.charging) return;
    if (this.player.stoneCount <= 0) {
      this.ui.showToast('没有石子', '靠近平台上的石子，按 E 拾取。', '', 1500);
      return;
    }
    this.charging = true;
    this.charge = 0;
    this.player.setCharging(true, 0);
    this.ui.setCharge(true, 0);
  }

  releaseCharge() {
    if (!this.charging) return;
    const charge = this.charge;
    this.charging = false;
    this.charge = 0;
    this.player.setCharging(false, 0);
    this.ui.setCharge(false, 0);
    if (this.player.stoneCount <= 0) return;
    this.player.stoneCount -= 1;
    this.player.updateStoneVisual();
    this.player.playThrow();
    const direction = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(this.player.pitch, this.player.yaw, 0, 'YXZ'));
    const origin = this.camera.position.clone().addScaledVector(direction, 0.65);
    origin.y -= 0.1;
    this.world.throwStone(origin, direction, charge);
    this.audio.throwStone(charge);
    this.stats.stonesThrown += 1;
    this.ui.showPointerHint(false);
    this.pushHud(true);
  }

  cancelCharge() {
    if (!this.charging) return;
    this.charging = false;
    this.charge = 0;
    this.player?.setCharging(false, 0);
    this.ui.setCharge(false, 0);
  }

  handleKeyDown(event) {
    if (event.repeat) {
      if (this.state === STATE.PLAYING && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'].includes(event.code)) {
        event.preventDefault();
      }
      return;
    }
    const code = event.code;
    const key = event.key;
    if (this.state === STATE.MENU) {
      if (this.ui.isHelpOpen() && ['Escape', 'Enter', 'KeyH'].includes(code)) {
        event.preventDefault();
        this.closeHelp();
        return;
      }
      if (code === 'Enter') {
        event.preventDefault();
        this.startLevel(this.ui.selectedLevel);
      } else if (code === 'KeyM') {
        this.toggleMute();
      } else if (code === 'KeyH') {
        this.openHelp();
      }
      return;
    }
    if (this.state === STATE.KEYPAD) {
      if (code === 'Escape') {
        event.preventDefault();
        this.closeKeypad();
      } else if (code === 'Backspace') {
        event.preventDefault();
        this.keypadInput('backspace');
      } else if (code === 'Enter' || code === 'NumpadEnter') {
        event.preventDefault();
        this.keypadInput('enter');
      } else if (/^(Digit|Numpad)[0-9]$/.test(code)) {
        event.preventDefault();
        this.keypadInput(code.slice(-1));
      }
      return;
    }
    if (this.state === STATE.HELP) {
      if (code === 'Escape' || code === 'Enter' || code === 'KeyH') {
        event.preventDefault();
        this.closeHelp();
      }
      return;
    }
    if (this.state === STATE.PAUSED) {
      if (code === 'Escape' || code === 'Enter') {
        event.preventDefault();
        this.resumeGame();
      } else if (code === 'KeyM') {
        this.toggleMute();
      }
      return;
    }
    if (this.state === STATE.LOST) {
      if (code === 'Enter') {
        event.preventDefault();
        this.restartRun();
      }
      return;
    }
    if (this.state === STATE.WON) {
      if (code === 'Enter') {
        event.preventDefault();
        this.backToMenu();
      }
      return;
    }
    if (this.state !== STATE.PLAYING) return;

    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(code)) event.preventDefault();
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        this.input.forward = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.input.back = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.input.left = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.input.right = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.input.sprint = true;
        break;
      case 'Space':
        this.input.jumpPressed = true;
        this.input.jumpHeld = true;
        break;
      case 'KeyE':
        this.interact();
        break;
      case 'KeyF': {
        const on = this.player.toggleFlashlight();
        this.ui.showToast(on ? '手电已打开' : '手电已关闭', '', '', 1000);
        break;
      }
      case 'KeyM':
        this.toggleMute();
        break;
      case 'KeyH':
        this.openHelp();
        break;
      case 'Escape':
        this.pauseGame();
        break;
      default:
        break;
    }
  }

  handleKeyUp(event) {
    switch (event.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.input.forward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.input.back = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.input.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.input.right = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.input.sprint = false;
        break;
      case 'Space':
        this.input.jumpHeld = false;
        break;
      default:
        break;
    }
  }

  interact() {
    if (this.levelId === 2) {
      this.interactMaze();
      return;
    }
    if (this.state !== STATE.PLAYING) return;
    if (this.world.isNearKeypad(this.player.position, 3.75)) {
      this.openKeypad();
      return;
    }
    if (this.player.inWater) return;
    const stone = this.world.getStoneTargetForPlayer(this.player);
    if (stone) {
      if (this.player.stoneCount >= 5) {
        this.ui.showToast('拿不下了', '最多携带 5 块石子。先用掉一块。', '', 1500);
        return;
      }
      if (this.world.takeStone(stone)) {
        this.player.stoneCount += 1;
        this.player.setStoneCount(this.player.stoneCount);
        this.player.playPickup();
        this.audio.pickupStone();
        this.stats.stonesPicked += 1;
        if (this.player.stoneCount === 1) {
          this.ui.showToast('拾起石子', '按住左键蓄力，松开扔向远处。', 'safe', 2100);
        }
        this.pushHud(true);
      }
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    this.ui.setMuted(this.muted);
    if (this.state === STATE.PLAYING && !this.muted) {
      this.audio.start().catch(() => {});
    }
  }

  documentBlur() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  collectPlatformProgress() {
    if (this.state !== STATE.PLAYING) return;
    const index = this.player.currentPlatformIndex;
    if (index !== this.lastPlatformIndex) {
      const previous = this.lastPlatformIndex;
      this.lastPlatformIndex = index;
      if (index >= 0 && index !== previous) {
        this.stats.maxPlatform = Math.max(this.stats.maxPlatform, index);
        const result = this.world.collectDigit(index);
        if (result) {
          this.stats.collected = this.world.collectedDigits.size;
          this.ui.updateCodeSlots(this.world.codeSlots);
          this.ui.showDigitToast(result.slot, result.digit, this.stats.collected);
          this.audio.codeDigit(result.slot);
          if (result.allCollected) {
            const run = this.runId;
            this.setTimer(() => {
              if (run !== this.runId || this.state !== STATE.PLAYING) return;
              this.ui.showToast('密码集齐', '去水池尽头的闸门，把四个数字输进去。', 'safe', 3200);
            }, 1900);
          }
        }
      }
    }
  }

  getInteraction() {
    if (!this.player || this.state !== STATE.PLAYING) return null;
    if (this.levelId === 2) return this.getMazeInteraction();
    if (this.player.inWater) {
      const mantle = this.player.getMantlePrompt();
      if (mantle) return { type: 'mantle', key: 'Space', text: mantle.label, sub: '它正在靠近' };
      return null;
    }
    if (this.world.isNearKeypad(this.player.position, 3.75)) {
      const count = this.world.collectedDigits.size;
      return {
        type: 'door',
        key: 'E',
        text: '输入密码',
        sub: count >= 4 ? '四块碎片已集齐' : `密码碎片 ${count} / 4`,
      };
    }
    const stone = this.world.getStoneTargetForPlayer(this.player);
    if (stone && this.player.stoneCount < 5) {
      return { type: 'stone', key: 'E', text: '拾起石子', sub: '用声音引开它' };
    }
    if (stone && this.player.stoneCount >= 5) {
      return { type: 'stone-full', key: 'E', text: '石子已满', sub: '先用掉一块' };
    }
    return null;
  }

  updatePrompt() {
    if (!this.player || this.state !== STATE.PLAYING) {
      this.ui.setPrompt(null);
      return;
    }
    if (this.levelId === 2) {
      if (this.hidingCabinet) {
        this.ui.setPrompt(null);
        return;
      }
      const mazeInteraction = this.getMazeInteraction();
      if (!mazeInteraction) {
        this.ui.setPrompt(null);
        return;
      }
      this.ui.setPrompt(mazeInteraction.key, mazeInteraction.text, mazeInteraction.sub, { highlight: true });
      return;
    }
    const interaction = this.getInteraction();
    if (!interaction) {
      this.ui.setPrompt(null);
      return;
    }
    this.ui.setPrompt(interaction.key, interaction.text, interaction.sub, { highlight: true });
  }

  setWaterFromPlayer() {
    if (!this.player) return;
    if (this.levelId === 2) {
      this.ui.setWater(false);
      return;
    }
    this.ui.setWater(this.player.inWater || this.camera.position.y < -0.1);
  }

  getStatsSummary() {
    if (this.levelId === 2) {
      return {
        time: this.stats.elapsed,
        gates: this.mazeWorld?.openedGateCount || 0,
        hides: this.stats.hides || 0,
        depth: this.mazeWorld?.getWaterDepth() || 0,
      };
    }
    return {
      time: this.stats.elapsed,
      falls: this.stats.falls,
      stonesThrown: this.stats.stonesThrown,
      collected: this.world?.collectedDigits.size || 0,
      code: this.world?.code || '0000',
    };
  }

  updatePlaying(dt) {
    if (this.levelId === 2) {
      this.updateMazePlaying(dt);
      return;
    }
    const { player, monster, world } = this;
    if (!player || !monster) return;
    this.stats.elapsed += dt;
    player.update(dt, this.input, { slow: false });
    this.input.jumpPressed = false;
    if (this.charging) {
      this.charge = Math.min(1, this.charge + dt * 1.15);
      this.player.setCharging(true, this.charge);
      this.ui.setCharge(true, this.charge);
    }
    this.collectPlatformProgress();
    monster.update(dt, player, true);
    if (this.state !== STATE.PLAYING && this.state !== STATE.GRABBED) {
      // The ground state can only change to grabbed here.
    }
    world.update(dt, player, this.camera);
    this.updatePrompt();
    this.audio.update(dt, {
      danger: monster.getDangerLevel(player),
      inWater: player.inWater,
      moving: false,
      speed: 0,
    });
    this.setWaterFromPlayer();
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.08;
      this.pushHud();
    }
  }

  pushHud(force = false) {
    if (!this.player || !this.world || !this.monster) return;
    if (this.levelId === 2) {
      this.pushMazeHud(force);
      return;
    }
    if (!force && !['playing', 'grabbed', 'keypad', 'paused'].includes(this.state)) return;
    const inWater = this.player.inWater;
    const onSafePool = this.player.isInsidePool() && !inWater;
    let surface = 'deck';
    if (inWater) surface = 'water';
    else if (onSafePool) surface = this.player.onGround ? 'platform' : 'air';
    else if (!this.player.onGround) surface = 'deck';
    const nearDoor = this.world.isNearKeypad(this.player.position, 4.5);
    this.ui.updateHud({
      stage: Math.max(0, this.stats.maxPlatform + 1),
      totalPlatforms: this.world.platforms.length,
      distanceToGate: Math.hypot(this.player.position.x - DOOR_POSITION.x, this.player.position.z - DOOR_POSITION.z),
      monsterState: this.monster.state,
      monsterDistance: this.monster.getDistanceToPlayer(this.player),
      danger: this.monster.getDangerLevel(this.player),
      surface,
      playerSafe: onSafePool,
      inWater,
      stones: this.player.stoneCount,
      charging: this.charging,
      charge: this.charge,
      nearDoor,
    });
  }

  updateGrabbed(dt) {
    const { player, monster } = this;
    if (!player || !monster) return;
    this.world.update(dt, player, this.camera);
    monster.update(dt, player, true);
    const dx = monster.position.x - player.position.x;
    const dz = monster.position.z - player.position.z;
    const targetYaw = Math.atan2(-dx, -dz);
    const headWorld = new THREE.Vector3();
    monster.head.getWorldPosition(headWorld);
    const eyeY = player.position.y + EYE_HEIGHT;
    const targetPitch = Math.atan2(headWorld.y - eyeY, Math.max(0.7, Math.hypot(dx, dz)));
    player.yaw = dampAngle(player.yaw, targetYaw, 5.5, dt);
    player.pitch = damp(player.pitch, clamp(targetPitch, this.levelId === 2 ? -0.9 : -0.6, 0.7), 4.5, dt);
    player.updateCamera(dt, { speed: 0, moving: false });
    player.addShake(0.04);
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.08;
      this.pushHud();
    }
  }

  updateWinning(dt) {
    if (!this.player) return;
    if (this.levelId === 2) {
      this.updateMazeWinning(dt);
      return;
    }
    this.winElapsed += dt;
    if (!this.winKeypadHidden && this.winElapsed >= 0.95) {
      this.winKeypadHidden = true;
      this.ui.hideKeypad();
    }
    if (this.winElapsed >= 2.7) {
      this.finishWin();
      return;
    }
    this.world.update(dt, this.player, this.camera);
    this.monster?.update(dt, this.player, false);
    const targetYaw = Math.atan2(-(DOOR_POSITION.x - this.player.position.x), -(DOOR_POSITION.z - this.player.position.z));
    this.player.yaw = dampAngle(this.player.yaw, targetYaw, 2.2, dt);
    const eyeY = this.player.position.y + EYE_HEIGHT;
    const targetPitch = Math.atan2(2.2 - eyeY, Math.max(1, Math.hypot(DOOR_POSITION.x - this.player.position.x, DOOR_POSITION.z - this.player.position.z)));
    this.player.pitch = damp(this.player.pitch, targetPitch, 2.2, dt);
    this.player.updateCamera(dt, { speed: 0, moving: false });
    this.player.addShake(0.012);
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.12;
      this.pushHud();
    }
  }

  updateMenu(dt) {
    this.updateMenuCamera(dt);
    this.monster?.update(dt, this.player, false);
    this.world?.update(dt, this.player, this.camera);
    this.player?.setEnabled(false);
  }

  updateIdleWorld(dt) {
    // Pause screens keep the current level breathing behind the glass.
    this.monster?.update(dt, this.player, false);
    this.world?.update(dt, this.player, this.camera);
  }

  updateCameraForWin(dt) {
    this.updateWinning(dt);
  }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  animate = () => {
    if (!this.ready) return;
    requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.state === STATE.MENU) {
      this.updateMenu(dt);
    } else if (this.state === STATE.PLAYING) {
      this.updatePlaying(dt);
    } else if (this.state === STATE.GRABBED) {
      this.updateGrabbed(dt);
    } else if (this.state === STATE.WINNING) {
      this.updateWinning(dt);
    } else if (this.state === STATE.PAUSED || this.state === STATE.KEYPAD || this.state === STATE.HELP) {
      this.updateIdleWorld(dt);
    } else if (this.state === STATE.LOST || this.state === STATE.WON) {
      this.world?.update(dt, this.player, this.camera);
      this.monster?.update(dt, this.player, false);
    } else if (this.state === STATE.LOADING) {
      // no-op
    }
    if (this.state !== STATE.MENU && this.state !== STATE.LOADING && this.levelId === 1) {
      this.ui.setWater(this.player?.inWater || this.camera.position.y < -0.1);
    }
    this.render();
  };
}

const game = new Game();
window.__waterGameBoot = game;
