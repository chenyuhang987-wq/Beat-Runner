/* ============================================================
   Beat Runner - 界面管理 (ui.js)
   负责屏幕切换、HUD 更新、节拍指示器、通知系统
   ============================================================ */

var BeatUI = (function() {
  'use strict';

  // ============================================================
  // 当前屏幕状态
  // ============================================================
  var currentScreen = 'loading';
  var currentLevelId = 1;
  var _pendingStartLevel = null;  // 引导完成后要启动的关卡
  var tutorialReturnToGame = false;
  var GUIDE_STEP_COUNT = 5;
  var STORY_PAGE_COUNT = 3;
  var storyPage = 0;
  var TALENTS = {
    1: { id:1, name:'积分共鸣', short:'积分 ×2', summary:'所有积分 ×2' },
    2: { id:2, name:'本能跃迁', short:'20% 自动跳跃', summary:'碰到普通障碍时 20% 概率自动跳过' },
    3: { id:3, name:'快速充能', short:'音盾 CD -3s', summary:'A 音盾冷却从 18 秒缩短至 15 秒' }
  };
  var selectedTalentId = 1;
  var talentAnimationTimer = null;

  var storyImages = [
    'assets/story/story-1.png',
    'assets/story/story-2.png',
    'assets/story/story-3.png'
  ];

  // 所有屏幕元素
  var screens = {};

  // HUD 元素缓存
  var hudEls = {};

  // 节拍灯状态
  var beatDots = [];
  var hudBeatDots = [];

  // Toast 定时器
  var toastTimer = null;
  var sectionTransitionTimer = null;
  var pendingLevelEndResult = null;
  var FINAL_ACHIEVEMENT_STORAGE_KEY = 'beatrunner_music_messenger_shown';

  // ============================================================
  // 初始化
  // ============================================================
  function init() {
    // 缓存屏幕
    var screenIds = [
      'story','achievement','loading','title','levels','talents','tutorial',
      'settings','pause','win','fail','guide'
    ];
    screenIds.forEach(function(id) {
      screens[id] = document.getElementById('screen-' + id);
    });

    // 缓存 HUD 元素
    hudEls = {
      hud:      document.getElementById('hud'),
      score:    document.getElementById('hud-score'),
      best:     document.getElementById('hud-best'),
      combo:    document.getElementById('hud-combo'),
      lives:    document.getElementById('hud-lives'),
      progress: document.getElementById('hud-progress'),
      time:     document.getElementById('hud-time'),
      levelName:document.getElementById('hud-level-name'),
      musicCue: document.getElementById('hud-music-cue'),
      songTitle: document.getElementById('hud-song-title'),
      lyric: document.getElementById('hud-lyric'),
      section: document.getElementById('hud-section'),
      sectionTransition: document.getElementById('section-transition'),
      sectionTransitionName: document.getElementById('section-transition-name'),
      sectionTransitionSong: document.getElementById('section-transition-song'),
      energy:   document.getElementById('hud-energy'),
      skillACd: document.getElementById('skill-a-cd'),
      skillSCd: document.getElementById('skill-s-cd'),
      skillDCd: document.getElementById('skill-d-cd'),
      skillFCd: document.getElementById('skill-f-cd'),
      skillAStatus: document.getElementById('skill-a-status'),
      skillSStatus: document.getElementById('skill-s-status'),
      skillDStatus: document.getElementById('skill-d-status'),
      skillFStatus: document.getElementById('skill-f-status'),
      skillASlot: document.getElementById('skill-a'),
      skillSSlot: document.getElementById('skill-s'),
      skillDSlot: document.getElementById('skill-d'),
      skillFSlot: document.getElementById('skill-f'),
      talentName: document.getElementById('hud-talent-name'),
    };

    // 节拍点（标题页）
    beatDots = [
      document.getElementById('beat-dot-1'),
      document.getElementById('beat-dot-2'),
      document.getElementById('beat-dot-3'),
      document.getElementById('beat-dot-4'),
    ];

    // 节拍点（HUD）
    hudBeatDots = [
      document.getElementById('hud-beat-1'),
      document.getElementById('hud-beat-2'),
      document.getElementById('hud-beat-3'),
      document.getElementById('hud-beat-4'),
    ];

    initTalentSystem();
    bindEvents();
    buildLevelCards();
    syncSettings();
  }

  // ============================================================
  // 屏幕切换
  // ============================================================
  function showScreen(name) {
    // 隐藏所有屏幕
    Object.keys(screens).forEach(function(k) {
      if (screens[k]) {
        screens[k].classList.remove('active');
        screens[k].setAttribute('aria-hidden', 'true');
      }
    });

    // 显示 HUD 或隐藏
    if (name === 'game') {
      if (hudEls.hud) hudEls.hud.classList.remove('hidden');
    } else {
      if (hudEls.hud) hudEls.hud.classList.add('hidden');
    }

    if (name !== 'game' && screens[name]) {
      screens[name].classList.add('active');
      screens[name].setAttribute('aria-hidden', 'false');
    }
    currentScreen = name;
    document.body.setAttribute('data-screen', name);

    if (name === 'title' && window.BeatMain) {
      window.BeatMain.startTitleAnimation();
    }
  }

  // ============================================================
  // 构建关卡选择卡片
  // ============================================================
  function buildLevelCards() {
    var container = document.getElementById('level-cards');
    if (!container) return;
    container.innerHTML = '';

    var levels = BeatLevels.getAllLevels();
    var progress = BeatLevels.loadProgress();

    levels.forEach(function(lv) {
      var unlocked = progress.unlocked.indexOf(lv.id) !== -1;
      var best = BeatLevels.getBestScore(lv.id);

      var card = document.createElement('div');
      card.className = 'level-card' + (unlocked ? '' : ' locked');
      card.setAttribute('data-level', lv.id);
      card.setAttribute('role', unlocked ? 'button' : 'group');
      if (unlocked) card.setAttribute('tabindex', '0');

      var unlockHint = lv.id === 2 ? '通关第一关解锁' : '通关第二关解锁';

      card.innerHTML =
        '<div class="level-card-num">' + (unlocked ? lv.id : '🔒') + '</div>' +
        '<div class="level-card-info">' +
          '<h3>' + lv.subtitle + ' · ' + lv.name + '</h3>' +
          '<p>BPM ' + lv.bpm + ' · ' + lv.difficulty + '｜' + lv.mechanic + '</p>' +
          '<small>' + lv.musicTitle + '</small>' +
        '</div>' +
        '<div class="level-card-best">' +
          (best > 0 ? '最高分<br>' + best : (unlocked ? '可以挑战' : unlockHint)) +
        '</div>';

      if (unlocked) {
        card.addEventListener('click', function() {
          startGame(lv.id);
        });
        card.addEventListener('keydown', function(e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            startGame(lv.id);
          }
        });
      } else {
        card.addEventListener('click', function() {
          showToast(unlockHint);
        });
      }

      container.appendChild(card);
    });
  }

  // ============================================================
  // 绑定所有按钮事件（只绑定一次）
  // ============================================================
  function bindEvents() {
    // 标题页
    // 主菜单入口始终先展示任务简报，避免旧 localStorage 直接跳过新手说明
    safeClick('btn-start',    function() { startGame(1, true); });
    safeClick('btn-levels',   function() { buildLevelCards(); showScreen('levels'); });
    safeClick('btn-talents',  function() { renderTalentSelection(false); showScreen('talents'); });
    safeClick('btn-tutorial', function() { tutorialReturnToGame = false; showScreen('tutorial'); });
    safeClick('btn-settings', function() { showScreen('settings'); });

    // 故事序章只保留点击画面或空格继续，减少界面干扰。
    if (screens.story) {
      screens.story.addEventListener('click', function() { nextStoryPage(); });
    }

    // 最终成就图：点击继续进入结算。
    if (screens.achievement) {
      screens.achievement.addEventListener('click', function() { continueFromAchievement(); });
    }
    var achievementStage = document.getElementById('achievement-stage');
    if (achievementStage) {
      achievementStage.addEventListener('keydown', function(e) {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          continueFromAchievement();
        }
      });
    }

    // 关卡选择
    safeClick('btn-levels-back', function() { showScreen('title'); });
    function leaveTalentScreen() {
      showScreen('title');
    }
    safeTouchTap('btn-talents-back', leaveTalentScreen);
    safeTouchTap('btn-talents-close', leaveTalentScreen);
    [1,2,3].forEach(function(id) {
      safeClick('talent-option-' + id, function() { selectTalent(id, true); });
    });

    // 玩法说明
    safeClick('btn-tutorial-close', function() {
      if (tutorialReturnToGame && BeatGame.isRunning()) {
        tutorialReturnToGame = false;
        BeatGame.resumeGame();
        showScreen('game');
      } else {
        showScreen('title');
      }
    });

    // 设置页
    safeClick('btn-settings-back', function() { showScreen('title'); });

    // 音量滑块
    safeInput('volume-master', function(val) {
      BeatAudio.setMasterVolume(val / 100);
      document.getElementById('volume-master-val').textContent = val;
    });
    safeInput('volume-music', function(val) {
      BeatAudio.setMusicVolume(val / 100);
      document.getElementById('volume-music-val').textContent = val;
    });
    safeInput('volume-sfx', function(val) {
      BeatAudio.setSfxVolume(val / 100);
      document.getElementById('volume-sfx-val').textContent = val;
    });
    safeInput('mouse-sensitivity', function(val) {
      var sensitivity = BeatGame.setMouseSensitivity(val);
      var output = document.getElementById('mouse-sensitivity-value');
      if (output) output.textContent = sensitivity;
      try { localStorage.setItem('beatrunner_sensitivity', String(sensitivity)); } catch(e) {}
    });

    // 静音切换
    safeClick('btn-mute-toggle', function() {
      var muted = BeatAudio.toggleMute();
      var btn = document.getElementById('btn-mute-toggle');
      if (btn) {
        btn.textContent = muted ? '🔇 已静音' : '🔊 开启';
        btn.classList.toggle('muted', muted);
      }
    });

    // 手机端不能只依赖浏览器合成的 click：拖动、双指操作或轻微位移会取消 click。
    // 触屏/手写笔在 pointerdown 时立即释放技能；鼠标与键盘仍走 click，并抑制随后生成的重复 click。
    Array.prototype.forEach.call(document.querySelectorAll('.skill-slot'), function(slot) {
      var lastDirectTouchAt = 0;

      function triggerSkill(e, inputType) {
        if (e && e.preventDefault) e.preventDefault();
        if (e && e.stopPropagation) e.stopPropagation();

        var skill = slot.getAttribute('data-skill');
        if (!skill) return;

        slot.classList.remove('skill-tap-feedback');
        void slot.offsetWidth;
        slot.classList.add('skill-tap-feedback');
        setTimeout(function() { slot.classList.remove('skill-tap-feedback'); }, 170);

        slot.setAttribute('data-last-input', inputType || 'unknown');
        BeatGame.activateSkill(skill);
      }

      slot.addEventListener('pointerdown', function(e) {
        // 鼠标仍在 click 时触发，避免改变桌面端操作习惯；触摸与手写笔立即响应。
        if (e.pointerType === 'mouse') return;
        if (typeof e.button === 'number' && e.button > 0) return;
        lastDirectTouchAt = Date.now();
        triggerSkill(e, e.pointerType || 'pointer');
      });

      // 兼容不支持 Pointer Events 的旧版 iOS Safari。
      if (!window.PointerEvent) {
        slot.addEventListener('touchstart', function(e) {
          lastDirectTouchAt = Date.now();
          triggerSkill(e, 'touch');
        }, { passive: false });
      }

      slot.addEventListener('click', function(e) {
        // 触摸 pointerdown/touchstart 后通常还会产生一次 click，必须去重。
        if (Date.now() - lastDirectTouchAt < 900) {
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          return;
        }
        triggerSkill(e, e.detail === 0 ? 'keyboard' : 'mouse');
      });
    });

    // 暂停界面
    safeClick('btn-resume',       function() { BeatGame.resumeGame(); showScreen('game'); });
    safeClick('btn-restart-pause', function() { startGame(currentLevelId); });
    safeClick('btn-quit',         function() { BeatGame.stopGame(); showScreen('title'); });

    // 暂停按钮（HUD）
    safeClick('btn-pause', function() {
      if (BeatGame.isRunning() && !BeatGame.isPaused()) {
        BeatGame.pauseGame();
        showScreen('pause');
      }
    });

    // 游戏内随时可查看技能说明，关闭后自动继续
    safeClick('btn-skill-help', function() {
      if (BeatGame.isRunning()) {
        if (!BeatGame.isPaused()) BeatGame.pauseGame();
        tutorialReturnToGame = true;
        showScreen('tutorial');
      }
    });

    // 通关结算
    safeClick('btn-next-level', function() {
      var nextId = currentLevelId + 1;
      if (nextId <= 3 && BeatLevels.isUnlocked(nextId)) {
        startGame(nextId);
      } else {
        buildLevelCards();
        showScreen('levels');
      }
    });
    safeClick('btn-retry-win',  function() { startGame(currentLevelId); });
    safeClick('btn-win-menu',   function() { BeatGame.stopGame(); showScreen('title'); });

    // 失败界面
    safeClick('btn-retry',      function() { startGame(currentLevelId); });
    safeClick('btn-fail-menu',  function() { BeatGame.stopGame(); showScreen('title'); });

    // 引导弹窗
    initGuide();

    // 全局键盘
    document.addEventListener('keydown', onKeyDown);
  }

  // ============================================================
  // 键盘事件
  // ============================================================
  function onKeyDown(e) {
    // 防止滚动页面
    var gameKeys = ['KeyA','KeyS','KeyD','KeyF','Escape','KeyP','KeyM','KeyR','ArrowLeft','ArrowRight','Enter','Space'];
    if (gameKeys.indexOf(e.code) !== -1) e.preventDefault();

    if (currentScreen === 'story') {
      if (e.code === 'Space' || e.code === 'Enter') nextStoryPage();
      return;
    }

    if (currentScreen === 'achievement') {
      if (e.code === 'Space' || e.code === 'Enter') continueFromAchievement();
      return;
    }

    // 忽略浏览器按住按键产生的自动重复事件；真正的冷却校验仍由游戏状态机负责
    if (e.repeat && ['KeyA','KeyS','KeyD','KeyF'].indexOf(e.code) !== -1) return;

    // 静音在任何界面都可切换
    if (e.code === 'KeyM') {
      var globalMuted = BeatAudio.toggleMute();
      showToast(globalMuted ? '🔇 已静音' : '🔊 声音开启');
      return;
    }

    // 结算页支持 R 一键重开；原实现被“未运行”判断提前拦截
    if (e.code === 'KeyR' && (currentScreen === 'fail' || currentScreen === 'win')) {
      startGame(currentLevelId);
      return;
    }

    if (!BeatGame.isRunning()) return;

    switch(e.code) {
      case 'KeyA': BeatGame.activateSkill('shield'); break;
      case 'KeyS': BeatGame.activateSkill('slow');   break;
      case 'KeyD': BeatGame.activateSkill('dash');   break;
      case 'KeyF': BeatGame.activateSkill('burst');  break;
      case 'Escape':
      case 'KeyP':
        if (BeatGame.isPaused()) {
          BeatGame.resumeGame(); showScreen('game');
        } else {
          BeatGame.pauseGame(); showScreen('pause');
        }
        break;
    }
  }

  // ============================================================
  // 鼠标 / 触摸控制
  // ============================================================
  function initMouseControl() {
    var canvas = document.getElementById('gameCanvas');
    if (!canvas) return;
    var activePointerId = null;

    function setTargetFromX(clientX) {
      if (currentScreen !== 'game') return;
      BeatGame.setMouseTarget(clientX / window.innerWidth);
    }

    canvas.addEventListener('pointerdown', function(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      activePointerId = e.pointerId;
      if (canvas.setPointerCapture && e.pointerId !== undefined) {
        try { canvas.setPointerCapture(e.pointerId); } catch(err) {}
      }
      setTargetFromX(e.clientX);
      if (e.pointerType !== 'mouse' && e.cancelable) e.preventDefault();
    });

    canvas.addEventListener('pointermove', function(e) {
      // 桌面鼠标无需按下；触摸与手写笔必须从赛道上开始拖动
      if (e.pointerType === 'mouse' || activePointerId === e.pointerId) {
        setTargetFromX(e.clientX);
        if (e.pointerType !== 'mouse' && e.cancelable) e.preventDefault();
      }
    });

    function finishPointer(e) {
      if (activePointerId === e.pointerId) activePointerId = null;
    }
    canvas.addEventListener('pointerup', finishPointer);
    canvas.addEventListener('pointercancel', finishPointer);

    // 兼容较旧的 iOS Safari
    if (!window.PointerEvent) {
      canvas.addEventListener('touchmove', function(e) {
        if (!e.touches || !e.touches[0]) return;
        setTargetFromX(e.touches[0].clientX);
        if (e.cancelable) e.preventDefault();
      }, { passive: false });
    }
  }

  // ============================================================
  // 开始游戏
  // ============================================================
  function loadSelectedTalent() {
    var saved = 1;
    try { saved = parseInt(localStorage.getItem('beatrunner_talent'), 10) || 1; } catch(e) {}
    return TALENTS[saved] ? saved : 1;
  }

  function initTalentSystem() {
    selectedTalentId = loadSelectedTalent();
    renderTalentSelection(false);
  }

  function selectTalent(id, animate) {
    if (!TALENTS[id]) id = 1;
    selectedTalentId = id;
    try { localStorage.setItem('beatrunner_talent', String(id)); } catch(e) {}
    renderTalentSelection(animate !== false);
  }

  function renderTalentSelection(animate) {
    var talent = TALENTS[selectedTalentId] || TALENTS[1];
    [1,2,3].forEach(function(id) {
      var card = document.getElementById('talent-option-' + id);
      if (!card) return;
      var chosen = id === selectedTalentId;
      card.classList.toggle('selected', chosen);
      card.classList.remove('selecting');
      card.setAttribute('aria-checked', chosen ? 'true' : 'false');
      if (chosen && animate) {
        void card.offsetWidth;
        card.classList.add('selecting');
      }
    });

    setText('talent-current-label', talent.name);
    setText('talent-selection-name', talent.name);
    setText('talent-active-summary', '当前：' + talent.name + ' · ' + talent.summary);
    if (hudEls.talentName) hudEls.talentName.textContent = talent.name;

    var burst = document.getElementById('talent-selection-burst');
    if (burst && animate) {
      clearTimeout(talentAnimationTimer);
      burst.classList.remove('animating');
      void burst.offsetWidth;
      burst.classList.add('animating');
      talentAnimationTimer = setTimeout(function() {
        burst.classList.remove('animating');
      }, 720);
      showToast('天赋已锁定：' + talent.name, 1400);
    }
  }

  function getSelectedTalentId() {
    return selectedTalentId;
  }

  function getSelectedTalent() {
    return TALENTS[selectedTalentId] || TALENTS[1];
  }

  function startGame(levelId, forceGuide) {
    currentLevelId = levelId || 1;
    if (window.BeatMain && BeatMain.stopTitleAnimation) BeatMain.stopTitleAnimation();
    // AudioContext 必须在用户点击后创建/恢复，兼容 Chrome、Edge 与 Safari
    if (!BeatAudio.init()) {
      showToast('声音初始化失败，将以静音模式继续');
    }
    BeatAudio.resume();

    var lv = BeatLevels.getLevel(currentLevelId);
    if (hudEls.levelName) {
      hudEls.levelName.textContent = lv.subtitle + ' · ' + lv.name;
    }

    // 主菜单进入时强制显示完整教学；从选关或重开进入时只在首次显示
    if (currentLevelId === 1 && showGuideIfFirstTime(forceGuide)) {
      // 引导弹窗的"开始游戏！"按钮会调用 showScreen('game')
      // 此处先准备好 Level，但 startLevel 延迟到引导关闭后
      _pendingStartLevel = currentLevelId;
      return;
    }

    showScreen('game');
    BeatGame.startLevel(currentLevelId);
  }

  // ============================================================
  // 游戏回调：关卡开始
  // ============================================================
  function onGameStart(levelId) {
    currentLevelId = levelId;
    _lastLives = -1;  // 重置缓存，强制刷新生命图标
    var best = BeatLevels.getBestScore(levelId);
    var songInfo = BeatAudio.getSongInfo(levelId);
    if (hudEls.best) hudEls.best.textContent = best || 0;
    updateMusicCue({ songTitle:songInfo.title, lyric:songInfo.hook, section:'INTRO' }, false);
    updateLives(3);
    var isTouchDevice = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var startHint = isTouchDevice
      ? '在赛道上左右拖动｜点击底部 ASDF 技能'
      : '移动鼠标收集音符｜技能可点击或按 ASDF';
    var activeTalent = getSelectedTalent();
    if (hudEls.talentName) hudEls.talentName.textContent = activeTalent.name;
    showToast((levelId === 1 ? startHint : '新关卡开始：注意新的障碍节奏') + '｜天赋：' + activeTalent.name, 3200);
  }

  function updateMusicCue(meta, isStrong) {
    if (!meta) return;
    if (hudEls.songTitle && meta.songTitle) hudEls.songTitle.textContent = meta.songTitle;
    if (hudEls.lyric && meta.lyric) hudEls.lyric.textContent = '“' + meta.lyric + '”';
    if (hudEls.section && meta.section) hudEls.section.textContent = meta.section;
    if (hudEls.musicCue) {
      hudEls.musicCue.setAttribute('data-section', meta.section || 'INTRO');
      if (isStrong) {
        hudEls.musicCue.classList.remove('music-cue-pulse');
        hudEls.musicCue.classList.add('music-cue-pulse');
        setTimeout(function() {
          if (hudEls.musicCue) hudEls.musicCue.classList.remove('music-cue-pulse');
        }, 160);
      }
    }
  }

  function showSectionTransition(meta) {
    if (!meta || !hudEls.sectionTransition) return;
    clearTimeout(sectionTransitionTimer);
    if (hudEls.sectionTransitionName) hudEls.sectionTransitionName.textContent = meta.section || 'VERSE';
    if (hudEls.sectionTransitionSong) hudEls.sectionTransitionSong.textContent = meta.songTitle || '';
    hudEls.sectionTransition.classList.remove('hidden', 'section-transition-active');
    // 重新读取一次布局以便连续切段时也能重新播放入场动画。
    void hudEls.sectionTransition.offsetWidth;
    hudEls.sectionTransition.classList.add('section-transition-active');
    sectionTransitionTimer = setTimeout(function() {
      if (!hudEls.sectionTransition) return;
      hudEls.sectionTransition.classList.remove('section-transition-active');
      hudEls.sectionTransition.classList.add('hidden');
    }, 1450);
  }

  // ============================================================
  // HUD 更新（每帧调用）
  // ============================================================
  function updateHUD(state) {
    if (!state) return;

    if (hudEls.hud) {
      hudEls.hud.classList.toggle('combo-hot', state.combo >= 10);
      hudEls.hud.classList.toggle('combo-max', state.combo >= 30);
      hudEls.hud.setAttribute('data-music-section', state.musicSection || 'INTRO');
    }

    // 分数（整数显示）
    if (hudEls.score) hudEls.score.textContent = Math.floor(state.score);

    // Combo
    if (hudEls.combo) {
      hudEls.combo.textContent = state.combo > 0 ? 'x' + state.combo : '0';
      // 高连击放大效果
      if (state.combo >= 10) {
        hudEls.combo.style.fontSize = Math.min(32, 22 + state.combo * 0.3) + 'px';
        hudEls.combo.style.color = state.combo >= 30 ? '#ff2d78' : '#ffd700';
      } else {
        hudEls.combo.style.fontSize = '22px';
        hudEls.combo.style.color = '';
      }
    }

    // 生命值（只在变化时更新）
    updateLives(state.lives);

    // 关卡进度
    var prog = Math.min(100, (state.distance / state.totalDistance) * 100);
    if (hudEls.progress) hudEls.progress.style.width = prog.toFixed(1) + '%';
    if (hudEls.time) {
      var remaining = Math.max(0, Math.ceil(state.levelCfg.duration - state.elapsed / 1000));
      hudEls.time.textContent = Math.round(prog) + '% · ' + remaining + 's';
    }

    // 能量槽
    if (hudEls.energy) hudEls.energy.style.width = state.energy.toFixed(1) + '%';

    // 技能冷却
    updateSkillUI(state);
  }

  var _lastLives = -1;
  function updateLives(lives) {
    if (lives === _lastLives) return;
    _lastLives = lives;
    if (!hudEls.lives) return;
    hudEls.lives.innerHTML = '';
    for (var i = 0; i < 3; i++) {
      var heart = document.createElement('span');
      heart.textContent = i < lives ? '❤️' : '🖤';
      hudEls.lives.appendChild(heart);
    }
  }

  function updateSkillUI(state) {
    var skills = state && state.skills ? state.skills : state;
    var talentId = state && state.talentId ? state.talentId : selectedTalentId;
    var skillMap = {
      shield: { cd: hudEls.skillACd, status: hudEls.skillAStatus, slot: hudEls.skillASlot, maxCd: talentId === 3 ? 15000 : 18000 },
      slow:   { cd: hudEls.skillSCd, status: hudEls.skillSStatus, slot: hudEls.skillSSlot, maxCd: 15000 },
      dash:   { cd: hudEls.skillDCd, status: hudEls.skillDStatus, slot: hudEls.skillDSlot, maxCd: 12000 },
      burst:  { cd: hudEls.skillFCd, status: hudEls.skillFStatus, slot: hudEls.skillFSlot, maxCd: 0 },
    };

    Object.keys(skillMap).forEach(function(name) {
      var el = skillMap[name];
      var sk = skills[name];
      if (!sk || !el.slot) return;

      // 移除所有状态类
      el.slot.classList.remove('skill-active', 'skill-cooldown');

      if (sk.active) {
        el.slot.classList.add('skill-active');
        var activeText = '生效 ' + Math.max(1, Math.ceil(sk.activeRemain / 1000)) + 's';
        if (el.maxCd > 0) {
          var activeCdPct = ((el.maxCd - sk.cdRemain) / el.maxCd * 100).toFixed(1);
          if (el.cd) el.cd.style.width = activeCdPct + '%';
          activeText += ' · CD ' + (sk.cdRemain / 1000).toFixed(1) + 's';
        } else if (el.cd) {
          el.cd.style.width = '100%';
        }
        if (el.status) el.status.textContent = activeText;
      } else if (sk.cdRemain > 0 && el.maxCd > 0) {
        el.slot.classList.add('skill-cooldown');
        var pct = ((el.maxCd - sk.cdRemain) / el.maxCd * 100).toFixed(1);
        if (el.cd) el.cd.style.width = pct + '%';
        if (el.status) el.status.textContent = (sk.cdRemain / 1000).toFixed(1) + 's';
      } else {
        if (el.cd) el.cd.style.width = '100%';
        if (name === 'burst') {
          var state = BeatGame.getState();
          if (state && el.status) {
            el.status.textContent = state.energy >= 100 ? '就绪' : '需能量';
            if (el.cd) el.cd.style.width = state.energy.toFixed(1) + '%';
          }
        } else {
          if (el.status) el.status.textContent = '就绪';
        }
      }
    });
  }

  // ============================================================
  // 节拍灯
  // ============================================================
  function flashBeat(beatCount, isStrong) {
    var idx = (beatCount - 1) % 4; // 0~3

    // 重置所有
    beatDots.forEach(function(d, i) {
      if (d) d.classList.remove('beat-active', 'beat-strong');
    });
    hudBeatDots.forEach(function(d, i) {
      if (d) d.classList.remove('beat-active', 'beat-strong');
    });

    // 点亮当前
    var cls = isStrong ? 'beat-strong' : 'beat-active';
    if (beatDots[idx]) beatDots[idx].classList.add(cls);
    if (hudBeatDots[idx]) hudBeatDots[idx].classList.add(cls);

    // 短暂延迟后熄灭
    setTimeout(function() {
      if (beatDots[idx])    beatDots[idx].classList.remove(cls);
      if (hudBeatDots[idx]) hudBeatDots[idx].classList.remove(cls);
    }, 180);
  }

  // ============================================================
  // 技能状态回调
  // ============================================================
  function onSkillActivate(skillName) {
    var slotMap = { shield: 'skill-a', slow: 'skill-s', dash: 'skill-d', burst: 'skill-f' };
    var slot = document.getElementById(slotMap[skillName]);
    if (slot) slot.classList.add('skill-active');
    var state = BeatGame.getState();
    if (state) updateSkillUI(state);
  }

  function onSkillDeactivate(skillName) {
    var slotMap = { shield: 'skill-a', slow: 'skill-s', dash: 'skill-d', burst: 'skill-f' };
    var slot = document.getElementById(slotMap[skillName]);
    if (slot) {
      slot.classList.remove('skill-active');
      slot.classList.add('skill-cooldown');
    }
    var state = BeatGame.getState();
    if (state) updateSkillUI(state);
  }

  function flashSkillInvalid(skillName) {
    var slotMap = { shield: 'skill-a', slow: 'skill-s', dash: 'skill-d', burst: 'skill-f' };
    var slot = document.getElementById(slotMap[skillName]);
    if (!slot) return;
    slot.style.opacity = '0.3';
    setTimeout(function() { slot.style.opacity = ''; }, 200);
  }

  // ============================================================
  // 关卡结束回调
  // ============================================================
  function onLevelEnd(result) {
    if (shouldShowFinalAchievement(result)) {
      pendingLevelEndResult = result;
      showFinalAchievement();
      return;
    }
    if (result.passed) {
      showWinScreen(result);
    } else {
      showFailScreen(result);
    }
  }

  function shouldShowFinalAchievement(result) {
    return !!(result && result.levelId === 3 && result.passed && !hasShownFinalAchievement());
  }

  function hasShownFinalAchievement() {
    try { return localStorage.getItem(FINAL_ACHIEVEMENT_STORAGE_KEY) === '1'; } catch(e) {}
    return false;
  }

  function markFinalAchievementShown() {
    try { localStorage.setItem(FINAL_ACHIEVEMENT_STORAGE_KEY, '1'); } catch(e) {}
  }

  function showFinalAchievement() {
    var img = document.getElementById('achievement-image');
    if (img && !img.getAttribute('src')) {
      img.setAttribute('src', 'assets/story/achievement-music-messenger.png');
    }
    showScreen('achievement');
  }

  function continueFromAchievement() {
    if (currentScreen !== 'achievement') return;
    markFinalAchievementShown();
    var result = pendingLevelEndResult;
    pendingLevelEndResult = null;
    if (result) {
      showWinScreen(result);
    } else {
      showScreen('title');
    }
  }

  function showWinScreen(result) {
    setText('win-title', result.win ? '关卡通关！' : '评级达标！');
    setText('win-grade', result.grade);
    setText('win-score', result.score);
    setText('win-combo', result.maxCombo);
    setText('win-progress', result.completionPercent + '%');
    setText('win-notes', result.notesCollected + ' / ' + result.notesTotal);
    setText('win-lives', result.lives);
    setText('win-perfect', result.perfectCount);

    // 明确告诉玩家如何进入下一关
    var unlockEl = document.getElementById('win-unlock');
    if (unlockEl) {
      if (result.levelId < 3 && BeatLevels.isUnlocked(result.levelId + 1)) {
        var nextLevel = BeatLevels.getLevel(result.levelId + 1);
        unlockEl.innerHTML = (result.win ? '关卡完成，' : '已达到 ' + result.grade + ' 评级，') + '新关卡已解锁<br><strong>' + nextLevel.subtitle + ' · ' + nextLevel.name + '</strong> · BPM ' + nextLevel.bpm;
        unlockEl.classList.remove('hidden');
      } else {
        unlockEl.classList.add('hidden');
      }
    }

    // 评级颜色
    var gradeEl = document.getElementById('win-grade');
    if (gradeEl) {
      gradeEl.style.color = result.grade === 'S+' ? '#ff70ff' :
                            result.grade === 'S' ? '#ffd700' :
                            result.grade === 'A' ? '#39ff14' :
                            result.grade === 'B' ? '#00d4ff' : '#b455ff';
    }

    // 下一关按钮
    var nextBtn = document.getElementById('btn-next-level');
    if (nextBtn) {
      var hasNext = result.levelId < 3 && BeatLevels.isUnlocked(result.levelId + 1);
      nextBtn.textContent = hasNext ? '进入' + BeatLevels.getLevel(result.levelId + 1).name + ' →' : '返回选关';
      nextBtn.style.display = '';
    }

    // 更新最高分显示
    var best = BeatLevels.getBestScore(result.levelId);
    if (hudEls.best) hudEls.best.textContent = best;
    buildLevelCards();

    showScreen('win');
  }

  function showFailScreen(result) {
    setText('fail-grade', result.grade);
    setText('fail-score', result.score);
    setText('fail-combo', result.maxCombo);
    setText('fail-progress', result.completionPercent + '%');
    setText('fail-notes', result.notesCollected + ' / ' + result.notesTotal);
    showScreen('fail');
  }

  // ============================================================
  // 引导弹窗（首次进入）
  // ============================================================
  var guideStep = 0;
  var guideDone = false;

  function initGuide() {
    safeClick('btn-guide-next', function() {
      guideStep++;
      if (guideStep >= GUIDE_STEP_COUNT) {
        finishGuide();
      } else {
        updateGuideStep();
      }
    });
    safeClick('btn-guide-prev', function() {
      if (guideStep > 0) {
        guideStep--;
        updateGuideStep();
      }
    });
    safeClick('btn-guide-skip', finishGuide);
  }

  function finishGuide() {
    try { localStorage.setItem('beatrunner_guide', '1'); } catch(e) {}
    guideDone = true;
    var lvId = _pendingStartLevel || currentLevelId || 1;
    _pendingStartLevel = null;
    showScreen('game');
    BeatGame.startLevel(lvId);
  }

  function updateGuideStep() {
    for (var i = 0; i < GUIDE_STEP_COUNT; i++) {
      var el = document.getElementById('guide-step-' + i);
      if (el) el.classList.toggle('active', i === guideStep);
    }
    var pageEl = document.getElementById('guide-page');
    if (pageEl) pageEl.textContent = (guideStep + 1) + ' / ' + GUIDE_STEP_COUNT;

    var prevBtn = document.getElementById('btn-guide-prev');
    var nextBtn = document.getElementById('btn-guide-next');
    if (prevBtn) prevBtn.disabled = (guideStep === 0);
    if (nextBtn) nextBtn.textContent = guideStep === GUIDE_STEP_COUNT - 1 ? '开始闯关！' : '下一步';
  }

  function showGuideIfFirstTime(forceGuide) {
    var done = null;
    try { done = localStorage.getItem('beatrunner_guide'); } catch(e) {}
    if (forceGuide || !done) {
      guideStep = 0;
      guideDone = false;
      updateGuideStep();
      showScreen('guide');
      return true;
    }
    return false;
  }

  // ============================================================
  // 故事序章（三页）
  // ============================================================
  function startStory() {
    storyPage = 0;
    if (typeof Image !== 'undefined') {
      storyImages.forEach(function(src) {
        var preload = new Image();
        preload.src = src;
      });
    }
    updateStoryPage();
    showScreen('story');
    var card = document.getElementById('story-page-card');
    if (card) {
      card.classList.remove('story-page-intro');
      void card.offsetWidth;
      card.classList.add('story-page-intro');
    }
  }

  function nextStoryPage() {
    if (currentScreen !== 'story') return;
    if (storyPage >= STORY_PAGE_COUNT - 1) {
      finishStory();
      return;
    }
    storyPage++;
    updateStoryPage();
  }

  function updateStoryPage() {
    var image = document.getElementById('story-image');
    var pageLabel = document.getElementById('story-page-label');
    var newSrc = storyImages[storyPage];
    if (image) {
      image.src = newSrc;
      image.alt = '故事序章第 ' + (storyPage + 1) + ' 页';
    }
    if (pageLabel) pageLabel.textContent = (storyPage + 1) + ' / ' + STORY_PAGE_COUNT;
    for (var i = 0; i < STORY_PAGE_COUNT; i++) {
      var dot = document.getElementById('story-dot-' + (i + 1));
      if (dot) dot.classList.toggle('active', i === storyPage);
    }
  }

  function finishStory() {
    if (currentScreen !== 'story') return;
    showScreen('loading');
    runLoadingBar(function() {
      showScreen('title');
      if (window.BeatMain) BeatMain.startTitleAnimation();
    });
  }

  // ============================================================
  // Toast 通知
  // ============================================================
  function showToast(msg, duration) {
    var toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function() {
      toast.classList.add('hidden');
    }, duration || 1800);
  }

  // ============================================================
  // 音效设置同步
  // ============================================================
  function syncSettings() {
    var s = BeatAudio.getSettings();

    var masterSlider = document.getElementById('volume-master');
    var musicSlider  = document.getElementById('volume-music');
    var sfxSlider    = document.getElementById('volume-sfx');

    if (masterSlider) { masterSlider.value = Math.round(s.master * 100); }
    if (musicSlider)  { musicSlider.value  = Math.round(s.music  * 100); }
    if (sfxSlider)    { sfxSlider.value    = Math.round(s.sfx    * 100); }

    var masterVal = document.getElementById('volume-master-val');
    var musicVal  = document.getElementById('volume-music-val');
    var sfxVal    = document.getElementById('volume-sfx-val');
    if (masterVal) masterVal.textContent = Math.round(s.master * 100);
    if (musicVal)  musicVal.textContent  = Math.round(s.music  * 100);
    if (sfxVal)    sfxVal.textContent    = Math.round(s.sfx    * 100);

    var muteBtn = document.getElementById('btn-mute-toggle');
    if (muteBtn && BeatAudio.getMuted()) {
      muteBtn.textContent = '🔇 已静音';
      muteBtn.classList.add('muted');
    }

    var sensitivity = 100;
    try {
      var savedSensitivity = parseInt(localStorage.getItem('beatrunner_sensitivity'), 10);
      if (!isNaN(savedSensitivity)) sensitivity = savedSensitivity;
    } catch(e) {}
    sensitivity = BeatGame.setMouseSensitivity(sensitivity);
    var sensitivitySlider = document.getElementById('mouse-sensitivity');
    var sensitivityValue = document.getElementById('mouse-sensitivity-value');
    if (sensitivitySlider) sensitivitySlider.value = sensitivity;
    if (sensitivityValue) sensitivityValue.textContent = sensitivity;
  }

  // ============================================================
  // 加载进度动画
  // ============================================================
  function runLoadingBar(onComplete) {
    var bar = document.getElementById('loading-bar');
    var text = document.getElementById('loading-text');
    var steps = [
      { p:20, t:'检查浏览器能力...' },
      { p:45, t:'加载关卡数据...' },
      { p:70, t:'准备画布...' },
      { p:90, t:'绑定控制...' },
      { p:100, t:'开始游戏！' }
    ];
    var i = 0;
    function next() {
      if (i >= steps.length) {
        setTimeout(onComplete, 80);
        return;
      }
      var s = steps[i++];
      if (bar)  bar.style.width  = s.p + '%';
      if (text) text.textContent = s.t;
      setTimeout(next, 90);
    }
    next();
  }

  // ============================================================
  // 工具
  // ============================================================
  function safeClick(id, fn) {
    var el = document.getElementById(id);
    if (!el) {
      console.error('[Beat Runner UI] 缺少按钮 #' + id);
      return false;
    }
    el.addEventListener('click', function(e) {
      e.preventDefault();
      fn(e);
    });
    return true;
  }

  // 触屏按钮不能只依赖 click：在滚动容器、iOS Safari 或轻微手指位移时，click 可能被取消。
  // 触摸/手写笔在 pointerdown 时立即响应，并屏蔽随后合成的 click；鼠标和键盘仍使用 click。
  function safeTouchTap(id, fn) {
    var el = document.getElementById(id);
    if (!el) {
      console.error('[Beat Runner UI] 缺少触控按钮 #' + id);
      return false;
    }

    var lastDirectTouchAt = 0;
    function directTrigger(e) {
      lastDirectTouchAt = Date.now();
      if (e && e.preventDefault) e.preventDefault();
      if (e && e.stopPropagation) e.stopPropagation();
      fn(e);
    }

    el.addEventListener('pointerdown', function(e) {
      if (e.pointerType === 'mouse') return;
      if (e.isPrimary === false) return;
      if (typeof e.button === 'number' && e.button > 0) return;
      directTrigger(e);
    });

    if (!window.PointerEvent) {
      el.addEventListener('touchstart', directTrigger, { passive: false });
    }

    el.addEventListener('click', function(e) {
      if (Date.now() - lastDirectTouchAt < 900) {
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        return;
      }
      if (e.preventDefault) e.preventDefault();
      fn(e);
    });
    return true;
  }

  function safeInput(id, fn) {
    var el = document.getElementById(id);
    if (el) {
      el.addEventListener('input', function() { fn(parseInt(this.value)); });
    }
  }

  function setText(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  // ============================================================
  // 公开接口
  // ============================================================
  return {
    init:              init,
    initMouseControl:  initMouseControl,
    showScreen:        showScreen,
    showToast:         showToast,
    updateHUD:         updateHUD,
    flashBeat:         flashBeat,
    onGameStart:       onGameStart,
    onLevelEnd:        onLevelEnd,
    onSkillActivate:   onSkillActivate,
    onSkillDeactivate: onSkillDeactivate,
    flashSkillInvalid: flashSkillInvalid,
    updateMusicCue:    updateMusicCue,
    showSectionTransition: showSectionTransition,
    startStory:          startStory,
    runLoadingBar:     runLoadingBar,
    showGuideIfFirstTime: showGuideIfFirstTime,
    getSelectedTalentId: getSelectedTalentId,
    getSelectedTalent:   getSelectedTalent,
    getCurrentScreen:  function() { return currentScreen; }
  };
})();
