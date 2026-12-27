import { formatTime } from './utils.js';

const STANCE = {
  platform: { title: '平台隐匿', sub: '它看不见平台上的你。保持跳跃。', icon: '◎', surface: '平台', className: 'safe' },
  air: { title: '腾空隐匿', sub: '还在水面上方。它没有看见你。', icon: '◇', surface: '空中', className: 'safe' },
  water: { title: '水声暴露', sub: '它听见了。向最近的平台按 SPACE 攀爬。', icon: '!', surface: '水面', className: 'water' },
  deck: { title: '岸上暴露', sub: '别让它看见你。可以用石子把声音引开。', icon: '△', surface: '岸上', className: 'exposed' },
};

const LEVEL_MENU = {
  1: {
    num: 'LEVEL 01',
    sub: '静水池 / STILL WATER',
    status: '禁区编号 01 · 水深 1.50 m',
    tagline: '水面很安静。<br>直到你<em>掉下去</em>。',
    brief: `
      <div class="brief-item"><strong>1000 × 1000 m</strong><span>废弃水乐园禁区</span></div>
      <div class="brief-item"><strong>4 个数字</strong><span>散落在跳跃平台上</span></div>
      <div class="brief-item"><strong>1.5 m 水深</strong><span>落水声会引来它</span></div>
      <div class="brief-item"><strong>1 次机会</strong><span>被抓住就结束</span></div>`,
    start: '进入静水池',
    controls: `<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动</span><span><kbd>Space</kbd> 跳跃 / 爬回平台</span><span><kbd>Shift</kbd> 冲刺</span><span><kbd>E</kbd> 拾取 / 密码锁</span><span><kbd>按住左键</kbd> 蓄力投石</span><span><kbd>F</kbd> 手电</span><span><kbd>M</kbd> 静音</span>`,
    note: '它看不见平台上的你。<br><strong>别掉进水里。</strong>',
    footer: '1000 m 禁区 / 双关卡开放',
  },
  2: {
    num: 'LEVEL 02',
    sub: '水迷宫 / THE DROWNED MAZE',
    status: '禁区编号 02 · 水深 0.90 m',
    tagline: '水会退。<br>它也会<em>干涸</em>。',
    brief: `
      <div class="brief-item"><strong>0.90 m 水深</strong><span>齐腰深的马赛克迷宫</span></div>
      <div class="brief-item"><strong>5 道水闸</strong><span>全部打开，它就死了</span></div>
      <div class="brief-item"><strong>11 个柜子</strong><span>藏进去，躲开它</span></div>
      <div class="brief-item"><strong>1 座奖杯</strong><span>找到迷宫出口</span></div>`,
    start: '进入水迷宫',
    controls: `<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 涉水移动</span><span><kbd>Shift</kbd> 快走 · 水声更大</span><span><kbd>E</kbd> 开闸 / 躲进柜子</span><span><kbd>F</kbd> 手电</span><span><kbd>M</kbd> 静音</span><span><kbd>Esc</kbd> 暂停</span>`,
    note: '它只有半个身子。<br><strong>柜子里它找不到你。</strong>',
    footer: '0.90 m 水深 / 5 道水闸 / 11 个柜子',
  },
};

const HELP = {
  1: {
    title: '走到门的那一边',
    copy: '水池上的平台是唯一的活路。每块平台都可能藏着数字，找到四个数字后去尽头的闸门输入密码。',
    controls: `
      <div><span>移动 / 冲刺</span><span><kbd>WASD</kbd> <kbd>Shift</kbd></span></div>
      <div><span>跳跃 / 攀爬</span><span><kbd>Space</kbd></span></div>
      <div><span>拾取石子 / 密码锁</span><span><kbd>E</kbd></span></div>
      <div><span>蓄力投掷石子</span><span><kbd>按住左键</kbd></span></div>
      <div><span>手电筒</span><span><kbd>F</kbd></span></div>
      <div><span>暂停 / 静音</span><span><kbd>Esc</kbd> <kbd>M</kbd></span></div>`,
    tip: '平台上的你是隐形的。掉进水里，它会听见你。石子落地的声音，能让它跑向别处。',
  },
  2: {
    title: '把水放干',
    copy: '迷宫里有五道水闸。每打开一道，水位就下降一点；五道全开，半个身子的丧尸就会干涸而死。找到出口，拿走奖杯。',
    controls: `
      <div><span>移动 / 快走</span><span><kbd>WASD</kbd> <kbd>Shift</kbd></span></div>
      <div><span>开闸 / 躲藏 / 离开柜子</span><span><kbd>E</kbd></span></div>
      <div><span>手电筒</span><span><kbd>F</kbd></span></div>
      <div><span>暂停 / 静音</span><span><kbd>Esc</kbd> <kbd>M</kbd></span></div>`,
    tip: '开闸的声音会把它引过来。闸门旁有柜子，进去后它看不见你。别在柜子里发出声音——虽然，它本来也听不见。',
  },
};

export class UI {
  constructor(game) {
    this.game = game;
    this.el = {};
    const ids = [
      'loading-screen', 'loading-progress', 'loading-status', 'menu-screen', 'start-button', 'start-label',
      'menu-help-button', 'menu-mute-button', 'menu-mute-label', 'menu-level-num', 'menu-level-sub',
      'menu-status-text', 'menu-tagline', 'menu-brief', 'menu-controls', 'menu-footer-right',
      'level-one-card', 'level-two-card', 'level-note', 'hud', 'stage-label', 'gate-distance', 'route-progress',
      'mission-panel', 'mission-eyebrow', 'mission-mini', 'mission-title', 'target-line', 'target-arrow',
      'target-label', 'target-distance', 'code-panel', 'code-slots', 'gate-panel', 'gate-slots',
      'gate-waterline', 'maze-depth-top', 'gate-hint', 'monster-panel', 'monster-name', 'monster-state',
      'monster-distance', 'danger-fill', 'stance-panel', 'stance-icon', 'stance-title', 'stance-sub',
      'height-label', 'water-depth-label', 'surface-label', 'stone-panel', 'stone-count', 'stone-pips',
      'stone-hint', 'hide-panel', 'hide-count', 'hide-hint', 'controls-hint', 'prompt-wrap', 'prompt-key',
      'prompt-text', 'prompt-sub', 'crosshair', 'toast', 'toast-title', 'toast-sub', 'pointer-hint',
      'chapter-card', 'chapter-eyebrow', 'chapter-title', 'chapter-sub', 'help-modal', 'help-close',
      'help-ok', 'help-title', 'help-copy', 'help-controls', 'help-tip', 'keypad-modal', 'keypad-card',
      'keypad-close', 'keypad-grid', 'keypad-display', 'keypad-status', 'keypad-known', 'keypad-msg',
      'pause-modal', 'pause-close', 'pause-time', 'pause-found', 'pause-falls', 'pause-found-label',
      'pause-falls-label', 'pause-controls', 'pause-mute-button', 'resume-button', 'restart-button', 'pause-menu-button',
      'win-screen', 'win-time', 'win-falls', 'win-stones', 'win-digits', 'win-code', 'win-next-button',
      'win-menu-button', 'win-retry-button', 'maze-win-screen', 'maze-win-time', 'maze-win-gates',
      'maze-win-hides', 'maze-win-depth', 'maze-win-retry-button', 'maze-win-menu-button',
      'lose-screen', 'lose-eyebrow', 'lose-title', 'lose-sub', 'lose-time', 'lose-falls', 'lose-digits',
      'lose-stat2-label', 'lose-stat3-label', 'lose-retry-button', 'lose-menu-button', 'lose-foot',
      'hud-mute-button', 'hud-pause-button', 'water-veil', 'danger-vignette', 'hit-flash',
      'hide-overlay', 'hide-status', 'hide-cabinet-no',
    ];
    for (const id of ids) this.el[id.replaceAll('-', '_')] = document.getElementById(id);
    this.codeSlotEls = [...this.el.code_slots.querySelectorAll('.code-slot')];
    this.gateSlotEls = [...this.el.gate_slots.querySelectorAll('.gate-slot')];
    this.codeFilled = new Set();
    this.toastTimer = null;
    this.chapterTimer = null;
    this.promptState = '';
    this.lastSurface = '';
    this.lastMonsterLabel = '';
    this.lastStones = -1;
    this.lastMazeStance = '';
    this.lastGateCount = -1;
    this.lastHideStatus = '';
    this.charging = false;
    this.keypadEntered = '';
    this.keypadKnown = '';
    this.keypadLocked = false;
    this.muted = false;
    this.keypadVisible = false;
    this.selectedLevel = 1;
    this.levelMode = 1;
    this.helpLevel = 1;
    this.hiding = false;
    this.bind();
    this.selectLevel(1, { silent: true });
  }

  bind() {
    const click = (id, handler) => {
      const element = document.getElementById(id);
      if (element) element.addEventListener('click', handler);
    };
    click('start-button', () => this.game.startLevel(this.selectedLevel));
    click('menu-help-button', () => this.game.openHelp());
    click('menu-mute-button', () => this.game.toggleMute());
    click('hud-mute-button', () => this.game.toggleMute());
    click('hud-pause-button', () => this.game.pauseGame());
    click('level-one-card', () => this.selectLevel(1));
    click('level-two-card', () => this.selectLevel(2));
    click('help-close', () => this.game.closeHelp());
    click('help-ok', () => this.game.closeHelp());
    click('keypad-close', () => this.game.closeKeypad());
    click('pause-close', () => this.game.resumeGame());
    click('resume-button', () => this.game.resumeGame());
    click('restart-button', () => this.game.restartRun());
    click('pause-menu-button', () => this.game.backToMenu());
    click('pause-mute-button', () => this.game.toggleMute());
    click('win-menu-button', () => this.game.backToMenu());
    click('win-retry-button', () => this.game.restartRun());
    click('win-next-button', () => this.game.startLevel(2));
    click('lose-retry-button', () => this.game.restartRun());
    click('lose-menu-button', () => this.game.backToMenu());
    click('maze-win-retry-button', () => this.game.restartRun());
    click('maze-win-menu-button', () => this.game.backToMenu());
    this.el.keypad_grid.addEventListener('click', event => {
      const button = event.target.closest('button[data-key]');
      if (!button) return;
      this.game.keypadInput(button.dataset.key);
    });
  }

  selectLevel(level, { silent = false } = {}) {
    const next = level === 2 ? 2 : 1;
    this.selectedLevel = next;
    this.levelMode = next;
    this.el.level_one_card.classList.toggle('active', next === 1);
    this.el.level_two_card.classList.toggle('active', next === 2);
    this.el.level_one_card.setAttribute('aria-selected', String(next === 1));
    this.el.level_two_card.setAttribute('aria-selected', String(next === 2));
    const data = LEVEL_MENU[next];
    this.el.menu_level_num.textContent = data.num;
    this.el.menu_level_sub.textContent = data.sub;
    this.el.menu_status_text.textContent = data.status;
    this.el.menu_tagline.innerHTML = data.tagline;
    this.el.menu_brief.innerHTML = data.brief;
    this.el.start_label.textContent = data.start;
    this.el.menu_controls.innerHTML = data.controls;
    this.el.level_note.innerHTML = data.note;
    this.el.menu_footer_right.textContent = data.footer;
    this.setHelpLevel(next);
    if (!silent) {
      this.el.level_note.classList.remove('fade-in');
      void this.el.level_note.offsetWidth;
      this.el.level_note.classList.add('fade-in');
    }
  }

  setLoading(progress, status) {
    if (this.el.loading_progress) this.el.loading_progress.style.width = `${Math.max(6, Math.min(100, progress))}%`;
    if (status && this.el.loading_status) this.el.loading_status.textContent = status;
  }

  hideLoading() {
    this.el.loading_screen.style.opacity = '0';
    this.el.loading_screen.style.visibility = 'hidden';
    setTimeout(() => this.el.loading_screen.classList.add('hidden'), 700);
  }

  showMenu() {
    this.el.menu_screen.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    this.el.chapter_card.classList.remove('show');
    this.el.pointer_hint.classList.remove('show');
    this.hideKeypad();
    this.hidePause();
    this.hideHelp();
    this.hideEndScreens();
    this.hideHideOverlay();
    this.clearToast();
    this.setWater(false);
    this.el.danger_vignette.style.opacity = '0';
    this.el.hide_panel.classList.add('hidden');
    this.el.hide_panel.classList.remove('hiding');
    document.body.classList.remove('in-game');
    this.selectLevel(this.selectedLevel, { silent: true });
  }

  enterGame(level = 1) {
    this.levelMode = level;
    this.el.menu_screen.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    this.hideHelp();
    this.hidePause();
    this.hideKeypad();
    this.hideEndScreens();
    this.hideHideOverlay();
    this.clearToast();
    this.resetCodeSlots();
    this.resetGateSlots();
    this.setHudLevel(level);
    this.lastStones = -1;
    this.lastSurface = '';
    this.lastMazeStance = '';
    this.lastMonsterLabel = '';
    this.lastGateCount = -1;
    this.setPrompt(null);
    this.setWater(false);
    document.body.classList.add('in-game');
    document.body.classList.toggle('level-2', level === 2);
  }

  setHudLevel(level) {
    this.levelMode = level;
    const isMaze = level === 2;
    this.el.code_panel.classList.toggle('hidden', isMaze);
    this.el.gate_panel.classList.toggle('hidden', !isMaze);
    this.el.stone_panel.classList.toggle('hidden', isMaze);
    this.el.hide_panel.classList.toggle('hidden', !isMaze);
    this.el.target_line.classList.toggle('hidden', !isMaze);
    this.el.mission_panel.classList.toggle('maze', isMaze);
    this.el.monster_panel.classList.toggle('half', isMaze);
    if (isMaze) {
      this.el.mission_eyebrow.textContent = '第二关 · 水迷宫';
      this.el.mission_mini.textContent = 'B-02 / 五道水闸';
      this.el.mission_title.textContent = '找到并打开五道水闸';
      this.el.stage_label.textContent = '闸门 0 / 5';
      this.el.gate_distance.textContent = '水深 0.90 m';
      this.el.monster_name.textContent = '半身丧尸 / HALF-BODY · 0.98 m';
      this.el.height_label.textContent = '身高 1.70 m';
      this.el.water_depth_label.textContent = '水深 0.90 m';
      this.el.surface_label.textContent = '迷宫';
      this.el.controls_hint.innerHTML = '<kbd>WASD</kbd> 涉水 &nbsp; <kbd>Shift</kbd> 快走 &nbsp; <kbd>E</kbd> 开闸/躲藏 &nbsp; <kbd>F</kbd> 手电 &nbsp; <kbd>M</kbd> 静音';
    } else {
      this.el.mission_eyebrow.textContent = '第一关 · 静水池';
      this.el.mission_mini.textContent = 'P-01 / 平台路线';
      this.el.mission_title.textContent = '穿过水池，输入四位密码';
      this.el.stage_label.textContent = '平台 0 / 20';
      this.el.gate_distance.textContent = '距闸门 114 m';
      this.el.monster_name.textContent = '南瓜头 / PUMPKIN';
      this.el.height_label.textContent = '身高 1.70 m';
      this.el.water_depth_label.textContent = '水深 1.50 m';
      this.el.surface_label.textContent = '平台';
      this.el.controls_hint.innerHTML = '<kbd>WASD</kbd> 移动 &nbsp; <kbd>Space</kbd> 跳跃 &nbsp; <kbd>E</kbd> 互动 &nbsp; <kbd>Shift</kbd> 冲刺 &nbsp; <kbd>M</kbd> 静音';
    }
  }

  startChapterIntro(level = 1) {
    clearTimeout(this.chapterTimer);
    if (level === 2) {
      this.el.chapter_eyebrow.textContent = 'CHAPTER 02 / THE DROWNED MAZE';
      this.el.chapter_title.innerHTML = '第二关 · <span>水迷宫</span>';
      this.el.chapter_sub.textContent = '0.90 m 水深 · 五道水闸 · 十一个柜子';
    } else {
      this.el.chapter_eyebrow.textContent = 'CHAPTER 01 / THE STILL POOL';
      this.el.chapter_title.innerHTML = '第一关 · <span>静水池</span>';
      this.el.chapter_sub.textContent = '不要玩水 · 不要发出声音';
    }
    this.el.chapter_card.classList.add('show');
    this.chapterTimer = setTimeout(() => this.el.chapter_card.classList.remove('show'), 3100);
  }

  setChapterVisible(visible) {
    this.el.chapter_card.classList.toggle('show', visible);
  }

  resetCodeSlots() {
    this.codeFilled.clear();
    for (const slot of this.codeSlotEls) {
      slot.textContent = '?';
      slot.classList.remove('filled', 'fresh');
    }
    this.el.code_panel.classList.remove('complete');
  }

  resetGateSlots() {
    this.lastGateCount = -1;
    this.gatesOpened = 0;
    for (const slot of this.gateSlotEls) {
      slot.classList.remove('opened', 'fresh');
      const status = slot.querySelector('.gate-status');
      if (status) status.textContent = '未开';
    }
    this.el.gate_waterline.classList.remove('complete');
  }

  updateCodeSlots(slots) {
    for (const slot of slots) {
      const el = this.codeSlotEls[slot.slot];
      if (!el) continue;
      if (slot.collected) {
        if (!this.codeFilled.has(slot.slot)) {
          this.codeFilled.add(slot.slot);
          el.textContent = String(slot.digit);
          el.classList.add('filled');
          el.classList.remove('fresh');
          void el.offsetWidth;
          el.classList.add('fresh');
          setTimeout(() => el.classList.remove('fresh'), 700);
        }
      } else if (!this.codeFilled.has(slot.slot)) {
        el.textContent = '?';
        el.classList.remove('filled');
      }
    }
    const all = slots.every(slot => slot.collected);
    this.el.code_panel.classList.toggle('complete', all);
  }

  updateGateSlots(count) {
    const safe = Math.max(0, Math.min(5, Math.floor(count)));
    if (safe === this.lastGateCount) return;
    const previous = this.lastGateCount;
    this.lastGateCount = safe;
    this.gatesOpened = safe;
    for (let i = 0; i < this.gateSlotEls.length; i += 1) {
      const slot = this.gateSlotEls[i];
      const open = i < safe;
      slot.classList.toggle('opened', open);
      const status = slot.querySelector('.gate-status');
      if (status) status.textContent = open ? '已开' : '未开';
      if (open && safe > previous) {
        slot.classList.remove('fresh');
        void slot.offsetWidth;
        slot.classList.add('fresh');
      }
    }
    this.el.gate_waterline.classList.toggle('complete', safe >= 5);
  }

  flashCodeSlot(index) {
    const el = this.codeSlotEls[index];
    if (!el) return;
    el.classList.remove('fresh');
    void el.offsetWidth;
    el.classList.add('fresh');
    setTimeout(() => el.classList.remove('fresh'), 750);
  }

  updateHud(data) {
    if (this.levelMode !== 1) return;
    const {
      stage = 0, totalPlatforms = 20, distanceToGate = 0, monsterState = 'patrol',
      monsterDistance = 0, danger = 0, surface = 'platform', playerSafe = false,
      inWater = false, stones = 0, charging = false, charge = 0, nearDoor = false,
    } = data;
    const safeStage = Math.max(0, Math.min(stage, totalPlatforms));
    this.el.stage_label.textContent = `平台 ${safeStage} / ${totalPlatforms}`;
    this.el.gate_distance.textContent = nearDoor ? '已抵达闸门 · 输入密码' : `距闸门 ${Math.round(distanceToGate)} m`;
    this.el.route_progress.style.width = `${(safeStage / totalPlatforms) * 100}%`;
    const stance = inWater ? 'water' : (surface === 'platform' || surface === 'air') ? (surface === 'platform' ? 'platform' : 'air') : 'deck';
    if (stance !== this.lastSurface) {
      this.lastSurface = stance;
      const info = STANCE[stance];
      this.el.stance_panel.className = `stance-panel hud-panel ${info.className === 'safe' ? '' : info.className}`;
      this.el.stance_title.textContent = info.title;
      this.el.stance_sub.textContent = info.sub;
      this.el.stance_icon.textContent = info.icon;
      this.el.surface_label.textContent = info.surface;
    }
    let monsterLabel = '它在池边游荡';
    if (inWater) monsterLabel = '它听见水声了';
    else if (playerSafe) monsterLabel = '它看不见你';
    else if (monsterState === 'hunt') monsterLabel = '它发现你了';
    else if (monsterState === 'investigate') monsterLabel = '它被声音吸引';
    else if (monsterState === 'search') monsterLabel = '它跟丢了你';
    else if (monsterState === 'catch' || monsterState === 'caught') monsterLabel = '它抓住你了';
    if (monsterLabel !== this.lastMonsterLabel) {
      this.lastMonsterLabel = monsterLabel;
      this.el.monster_state.textContent = monsterLabel;
      this.el.monster_state.classList.toggle('safe', playerSafe && !inWater);
    }
    this.el.monster_distance.textContent = `${Math.round(monsterDistance)} m`;
    this.el.danger_fill.style.width = `${Math.max(4, Math.min(100, danger * 100))}%`;
    this.el.danger_fill.style.opacity = `${0.45 + danger * 0.55}`;
    this.el.danger_vignette.style.opacity = `${Math.max(0, danger - 0.28) * 0.72}`;
    this.setWater(inWater);
    if (stones !== this.lastStones) {
      this.lastStones = stones;
      this.el.stone_count.textContent = String(stones);
      [...this.el.stone_pips.children].forEach((pip, index) => pip.classList.toggle('on', index < stones));
      this.el.stone_hint.textContent = stones > 0 ? '按住左键蓄力 · 松开投掷' : '平台上的石子 · 按 E 拾取';
    }
    this.setCharge(charging, charge);
  }

  updateMazeHud(data) {
    if (this.levelMode !== 2) return;
    const {
      gatesOpened = 0, waterDepth = 0.9, monsterState = 'patrol', monsterDistance = 0,
      danger = 0, hiding = false, hidingCabinet = 0, target = null, monsterDead = false,
      sprinting = false, nearCabinet = 0, cabinetCount = 11,
    } = data;
    this.updateGateSlots(gatesOpened);
    this.el.stage_label.textContent = `闸门 ${Math.min(gatesOpened, 5)} / 5`;
    this.el.gate_distance.textContent = `水深 ${waterDepth.toFixed(2)} m`;
    this.el.route_progress.style.width = `${Math.min(100, (gatesOpened / 5) * 100)}%`;
    this.el.maze_depth_top.textContent = `${waterDepth.toFixed(2)} m`;
    this.el.gate_hint.textContent = gatesOpened >= 5 ? (monsterDead ? '水已排空' : '它在干涸') : '打开所有水闸';
    this.el.water_depth_label.textContent = `水深 ${waterDepth.toFixed(2)} m`;
    this.el.height_label.textContent = '身高 1.70 m';
    this.el.hide_count.textContent = String(cabinetCount);
    if (target) {
      this.el.target_line.classList.remove('hidden');
      const deg = target.angle * (180 / Math.PI);
      this.el.target_arrow.style.transform = `rotate(${deg.toFixed(1)}deg)`;
      this.el.target_label.textContent = target.label;
      this.el.target_distance.textContent = `${Math.round(target.distance)} m`;
      this.el.target_line.classList.toggle('complete', target.kind === 'exit');
    } else {
      this.el.target_line.classList.add('hidden');
    }
    if (monsterDead) {
      this.el.mission_title.textContent = '找到迷宫出口';
    } else if (gatesOpened >= 5) {
      this.el.mission_title.textContent = '水正在退去，它在干涸';
    } else {
      this.el.mission_title.textContent = '找到并打开五道水闸';
    }
    let monsterLabel = '半个身子在水里游荡';
    if (monsterDead) monsterLabel = '它已经干涸';
    else if (monsterState === 'dying') monsterLabel = '它正在干涸';
    else if (hiding) monsterLabel = '它找不到你';
    else if (monsterState === 'hunt') monsterLabel = '它盯上你了';
    else if (monsterState === 'search') monsterLabel = '它在柜子外游荡';
    else if (monsterState === 'investigate') monsterLabel = '它听见了水声';
    else if (monsterState === 'catch' || monsterState === 'caught') monsterLabel = '它抓住你了';
    if (monsterLabel !== this.lastMonsterLabel) {
      this.lastMonsterLabel = monsterLabel;
      this.el.monster_state.textContent = monsterLabel;
      this.el.monster_state.classList.toggle('safe', hiding || monsterDead);
    }
    this.el.monster_distance.textContent = `${Math.round(monsterDistance)} m`;
    this.el.danger_fill.style.width = `${Math.max(4, Math.min(100, danger * 100))}%`;
    this.el.danger_fill.style.opacity = `${0.45 + danger * 0.55}`;
    this.el.danger_vignette.style.opacity = `${Math.max(0, danger - 0.28) * 0.72}`;
    this.setWater(false);

    let stanceKey = 'wade';
    let stanceInfo = {
      title: '涉水潜行',
      sub: '慢慢走，水声会传开。打开闸门时要格外小心。',
      icon: '≈',
      surface: '深水',
      className: 'safe',
    };
    if (monsterDead) {
      stanceKey = 'dry';
      stanceInfo = { title: '水已排空', sub: '它死了。迷宫安静下来，出口已经解锁。', icon: '✓', surface: '干涸', className: 'safe' };
    } else if (hiding) {
      stanceKey = 'hidden';
      stanceInfo = { title: '柜中隐匿', sub: '屏住呼吸。它看不见柜子里的你。', icon: '▣', surface: '柜中', className: 'safe' };
    } else if (monsterState === 'hunt' || monsterState === 'catch') {
      stanceKey = 'hunted';
      stanceInfo = { title: '它发现你了', sub: '快找柜子，或者绕过水道的拐角。', icon: '!', surface: '被追', className: 'water' };
    } else if (monsterState === 'dying') {
      stanceKey = 'dying';
      stanceInfo = { title: '它在干涸', sub: '水正在退去。别靠近它。', icon: '…', surface: '退水', className: 'safe' };
    } else if (sprinting) {
      stanceKey = 'noisy';
      stanceInfo = { title: '水声过大', sub: '快走会把水声传得很远。', icon: '≋', surface: '涉水', className: 'exposed' };
    }
    if (stanceKey !== this.lastMazeStance) {
      this.lastMazeStance = stanceKey;
      this.el.stance_panel.className = `stance-panel hud-panel ${stanceInfo.className === 'safe' ? '' : stanceInfo.className}`;
      this.el.stance_title.textContent = stanceInfo.title;
      this.el.stance_sub.textContent = stanceInfo.sub;
      this.el.stance_icon.textContent = stanceInfo.icon;
      this.el.surface_label.textContent = stanceInfo.surface;
    }
    if (hiding) {
      this.el.hide_panel.classList.add('hiding');
      this.el.hide_hint.textContent = '藏身中 · 按 E 离开柜子';
      this.showHideOverlay(hidingCabinet);
      this.updateHideStatus(monsterState, monsterDistance, danger);
    } else {
      this.el.hide_panel.classList.remove('hiding');
      this.el.hide_hint.textContent = nearCabinet
        ? `附近的 ${String(nearCabinet).padStart(2, '0')} 号柜子 · 按 E 躲藏`
        : '靠近闸门旁的柜子 · 按 E 躲藏';
      this.hideHideOverlay();
    }
  }

  setWater(on) {
    this.el.water_veil.classList.toggle('on', on);
  }

  setPrompt(key, text, sub = '', options = {}) {
    const state = key ? `${key}|${text}|${sub}|${options.highlight === false ? 0 : 1}` : '';
    if (state === this.promptState) return;
    this.promptState = state;
    if (!key) {
      this.el.prompt_wrap.classList.remove('visible');
      this.el.crosshair.classList.remove('interact');
      return;
    }
    this.el.prompt_key.textContent = key;
    this.el.prompt_text.textContent = text;
    this.el.prompt_sub.textContent = sub;
    this.el.prompt_wrap.classList.add('visible');
    this.el.crosshair.classList.toggle('interact', options.highlight !== false);
  }

  setCharge(active, value = 0) {
    if (this.levelMode !== 1) return;
    const clamped = Math.max(0, Math.min(1, value));
    this.el.crosshair.style.setProperty('--charge', `${clamped * 360}deg`);
    this.el.crosshair.classList.toggle('charging', active);
    if (active) this.el.stone_hint.textContent = `蓄力 ${Math.round(clamped * 100)}% · 松开投掷`;
  }

  showToast(title, sub = '', kind = '', duration = 2800) {
    clearTimeout(this.toastTimer);
    this.el.toast_title.textContent = title;
    this.el.toast_sub.textContent = sub;
    this.el.toast.className = `toast visible ${kind}`.trim();
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('visible'), duration);
  }

  showDigitToast(slotIndex, digit, collectedCount) {
    this.showToast(`记下数字 ${digit}`, `第 ${slotIndex + 1} 位密码 · 密码碎片 ${collectedCount} / 4`, 'digit', 3100);
    this.flashCodeSlot(slotIndex);
  }

  clearToast() {
    clearTimeout(this.toastTimer);
    this.el.toast.className = 'toast';
  }

  showDamageFlash() {
    this.el.hit_flash.classList.remove('on');
    void this.el.hit_flash.offsetWidth;
    this.el.hit_flash.classList.add('on');
    setTimeout(() => this.el.hit_flash.classList.remove('on'), 650);
  }

  showPointerHint(show) {
    this.el.pointer_hint.classList.toggle('show', show);
  }

  setPointerHintText(text) {
    this.el.pointer_hint.textContent = text;
  }

  isHelpOpen() {
    return !this.el.help_modal.classList.contains('hidden');
  }

  setHelpLevel(level) {
    this.helpLevel = level === 2 ? 2 : 1;
    const data = HELP[this.helpLevel];
    this.el.help_title.textContent = data.title;
    this.el.help_copy.textContent = data.copy;
    this.el.help_controls.innerHTML = data.controls;
    this.el.help_tip.textContent = data.tip;
    this.el.help_tip.style.color = this.helpLevel === 2 ? 'rgba(111,214,199,.72)' : 'rgba(255,144,83,.72)';
  }

  showHelp() {
    this.el.help_modal.classList.remove('hidden');
  }

  hideHelp() {
    this.el.help_modal.classList.add('hidden');
  }

  showHideOverlay(cabinetNumber = 1) {
    this.hiding = true;
    this.el.hide_cabinet_no.textContent = String(cabinetNumber).padStart(2, '0');
    this.el.hide_overlay.classList.add('visible');
    this.el.hide_overlay.setAttribute('aria-hidden', 'false');
    this.el.crosshair.classList.add('hidden');
  }

  hideHideOverlay() {
    this.hiding = false;
    this.el.hide_overlay.classList.remove('visible');
    this.el.hide_overlay.setAttribute('aria-hidden', 'true');
    this.el.crosshair.classList.remove('hidden');
    this.lastHideStatus = '';
  }

  updateHideStatus(monsterState, distance, danger) {
    let text = '屏住呼吸……';
    let className = '';
    if (monsterState === 'dying' || monsterState === 'dead') {
      text = '外面安静了。它已经干涸。';
      className = 'safe';
    } else if (monsterState === 'hunt' || monsterState === 'catch') {
      text = distance < 6 ? '它就在柜子外面。别动。' : '它还在找你。别出声。';
      className = 'danger';
    } else if (monsterState === 'search') {
      text = distance < 7 ? '它在柜子外游荡……屏住呼吸。' : '它正在附近搜寻……';
      className = 'danger';
    } else if (monsterState === 'investigate') {
      text = distance < 10 ? '它循着水声靠近了……' : '水声把它引向远处。';
      className = distance < 10 ? 'danger' : '';
    } else if (distance > 15) {
      text = '外面安静了。按 E 离开柜子。';
      className = 'safe';
    } else {
      text = '它还在附近。再等一会儿。';
    }
    if (text !== this.lastHideStatus) {
      this.lastHideStatus = text;
      this.el.hide_status.textContent = text;
      this.el.hide_status.className = `hide-status ${className}`.trim();
    }
  }

  showPause(stats = {}, level = 1) {
    this.el.pause_time.textContent = formatTime(stats.time || 0);
    if (level === 2) {
      this.el.pause_found.textContent = `${stats.gates || 0} / 5`;
      this.el.pause_found_label.textContent = '已开水闸';
      this.el.pause_falls.textContent = `${stats.hides || 0}`;
      this.el.pause_falls_label.textContent = '柜中藏身';
      this.el.pause_controls.innerHTML = `
        <div><span>涉水移动 / 快走</span><span><kbd>WASD</kbd> <kbd>Shift</kbd></span></div>
        <div><span>开闸 / 躲藏</span><span><kbd>E</kbd></span></div>
        <div><span>手电</span><span><kbd>F</kbd></span></div>
        <div><span>暂停 / 静音</span><span><kbd>Esc</kbd> <kbd>M</kbd></span></div>`;
    } else {
      this.el.pause_found.textContent = `${stats.collected || 0} / 4`;
      this.el.pause_found_label.textContent = '密码碎片';
      this.el.pause_falls.textContent = `${stats.falls || 0}`;
      this.el.pause_falls_label.textContent = '落水次数';
      this.el.pause_controls.innerHTML = `
        <div><span>跳跃 / 攀爬</span><span><kbd>Space</kbd></span></div>
        <div><span>拾取 / 互动</span><span><kbd>E</kbd></span></div>
        <div><span>蓄力投石</span><span><kbd>按住左键</kbd></span></div>
        <div><span>手电</span><span><kbd>F</kbd></span></div>`;
    }
    this.el.pause_modal.classList.remove('hidden');
    this.setPausedMute(this.muted);
  }

  hidePause() {
    this.el.pause_modal.classList.add('hidden');
  }

  showKeypad(knownDigits = []) {
    this.keypadLocked = false;
    this.keypadVisible = true;
    this.keypadEntered = '';
    this.el.keypad_card.classList.remove('shake');
    this.el.keypad_modal.classList.remove('hidden');
    this.el.keypad_msg.textContent = '';
    this.el.keypad_msg.className = 'keypad-msg';
    this.el.keypad_status.textContent = 'LOCKED';
    this.el.keypad_status.style.color = '';
    this.keypadKnown = knownDigits;
    this.setKeypadDisplay();
    this.setKnownDigits(knownDigits);
  }

  hideKeypad() {
    this.keypadVisible = false;
    this.el.keypad_modal.classList.add('hidden');
  }

  setKnownDigits(digits) {
    this.el.keypad_known.textContent = digits.map(value => (value === null || value === undefined ? '?' : String(value))).join(' ');
  }

  setKeypadDisplay() {
    const chars = this.keypadEntered.padEnd(4, '—').split('');
    const spans = this.el.keypad_display.querySelectorAll('span');
    spans.forEach((span, index) => {
      const char = chars[index] || '—';
      span.textContent = char;
      span.classList.toggle('empty', char === '—');
    });
  }

  updateKeypad(entered, knownDigits, allKnown, message = '') {
    this.keypadEntered = entered;
    this.setKeypadDisplay();
    this.setKnownDigits(knownDigits);
    this.el.keypad_msg.textContent = message || (allKnown ? '所有碎片已记录。输入四位密码。' : '还有数字没有找到。走到更多平台上去。');
    this.el.keypad_msg.className = 'keypad-msg';
  }

  keypadError(message) {
    this.keypadEntered = '';
    this.setKeypadDisplay();
    this.el.keypad_msg.textContent = message;
    this.el.keypad_msg.className = 'keypad-msg error';
    this.el.keypad_card.classList.remove('shake');
    void this.el.keypad_card.offsetWidth;
    this.el.keypad_card.classList.add('shake');
    setTimeout(() => this.el.keypad_card.classList.remove('shake'), 500);
  }

  keypadSuccess(code) {
    this.keypadLocked = true;
    this.keypadEntered = code;
    this.setKeypadDisplay();
    this.el.keypad_status.textContent = 'OPEN';
    this.el.keypad_status.style.color = '#9effc9';
    this.el.keypad_msg.textContent = '密码正确。闸门正在开启。';
    this.el.keypad_msg.className = 'keypad-msg';
  }

  setMuted(muted) {
    this.muted = muted;
    this.el.menu_mute_label.textContent = muted ? '声音关闭' : '声音开启';
    this.el.hud_mute_button.textContent = muted ? '×' : '♪';
    this.setPausedMute(muted);
  }

  setPausedMute(muted) {
    this.el.pause_mute_button.textContent = muted ? '关闭' : '开启';
    this.el.pause_mute_button.classList.toggle('on', !muted);
  }

  showWin(stats) {
    if (document.pointerLockElement) document.exitPointerLock();
    this.el.hud.classList.add('hidden');
    this.el.win_screen.classList.remove('hidden');
    this.el.lose_screen.classList.add('hidden');
    this.el.maze_win_screen.classList.add('hidden');
    this.hideKeypad();
    this.hidePause();
    this.hideHelp();
    this.hideHideOverlay();
    this.el.pointer_hint.classList.remove('show');
    this.el.prompt_wrap.classList.remove('visible');
    this.el.win_time.textContent = formatTime(stats.time || 0);
    this.el.win_falls.textContent = String(stats.falls || 0);
    this.el.win_stones.textContent = String(stats.stonesThrown || 0);
    this.el.win_digits.textContent = `${stats.collected || 4}/4`;
    this.el.win_code.textContent = stats.code || '0000';
    this.el.win_next_button.innerHTML = '进入第二关 · 水迷宫';
    this.el.win_next_button.classList.remove('hidden');
  }

  showMazeWin(stats) {
    if (document.pointerLockElement) document.exitPointerLock();
    this.el.hud.classList.add('hidden');
    this.el.maze_win_screen.classList.remove('hidden');
    this.el.win_screen.classList.add('hidden');
    this.el.lose_screen.classList.add('hidden');
    this.hideKeypad();
    this.hidePause();
    this.hideHelp();
    this.hideHideOverlay();
    this.el.pointer_hint.classList.remove('show');
    this.el.prompt_wrap.classList.remove('visible');
    this.el.maze_win_time.textContent = formatTime(stats.time || 0);
    this.el.maze_win_gates.textContent = `${stats.gates || 5}/5`;
    this.el.maze_win_hides.textContent = String(stats.hides || 0);
    this.el.maze_win_depth.textContent = `${(stats.depth ?? 0).toFixed(2)} m`;
  }

  showLose(stats = {}, level = 1) {
    if (document.pointerLockElement) document.exitPointerLock();
    this.el.hud.classList.add('hidden');
    this.el.lose_screen.classList.remove('hidden');
    this.el.win_screen.classList.add('hidden');
    this.el.maze_win_screen.classList.add('hidden');
    this.hideKeypad();
    this.hidePause();
    this.hideHelp();
    this.hideHideOverlay();
    this.el.pointer_hint.classList.remove('show');
    this.el.prompt_wrap.classList.remove('visible');
    if (level === 2) {
      this.el.lose_eyebrow.textContent = 'CAUGHT / 水声出卖了你';
      this.el.lose_title.textContent = '它抓住你了';
      this.el.lose_sub.textContent = '它只有半个身子，但这里是它的水。';
      this.el.lose_stat2_label.textContent = '已开水闸';
      this.el.lose_stat3_label.textContent = '柜中藏身';
      this.el.lose_falls.textContent = `${stats.gates || 0}/5`;
      this.el.lose_digits.textContent = String(stats.hides || 0);
      this.el.lose_foot.textContent = 'TIP · 开闸之后，先找柜子。';
    } else {
      this.el.lose_eyebrow.textContent = 'CAUGHT / 水声出卖了你';
      this.el.lose_title.textContent = '它抓住你了';
      this.el.lose_sub.textContent = '平台的规则只有一条：不要掉进水里。';
      this.el.lose_stat2_label.textContent = '落水次数';
      this.el.lose_stat3_label.textContent = '密码碎片';
      this.el.lose_falls.textContent = String(stats.falls || 0);
      this.el.lose_digits.textContent = `${stats.collected || 0}/4`;
      this.el.lose_foot.textContent = 'TIP · 落水后立刻向最近的平台按 SPACE 攀爬';
    }
    this.el.lose_time.textContent = formatTime(stats.time || 0);
    this.showDamageFlash();
  }

  hideEndScreens() {
    this.el.win_screen.classList.add('hidden');
    this.el.maze_win_screen.classList.add('hidden');
    this.el.lose_screen.classList.add('hidden');
  }

  setHudVisible(visible) {
    this.el.hud.classList.toggle('hidden', !visible);
  }

  closeAllOverlays() {
    this.hideHelp();
    this.hideKeypad();
    this.hidePause();
    this.hideEndScreens();
    this.hideHideOverlay();
  }
}
