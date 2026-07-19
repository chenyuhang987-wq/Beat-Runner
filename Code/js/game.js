/* ============================================================
   Beat Runner - 游戏核心逻辑 (game.js)
   包含：Canvas 渲染、伪3D赛道、碰撞、技能、粒子系统
   ============================================================ */

var BeatGame = (function() {
  'use strict';

  // ============================================================
  // 常量与配置
  // ============================================================
  var TRACK_COLS = 5;         // 赛道列数
  var BALL_RADIUS = 18;       // 小球半径(逻辑)
  var INVINCIBLE_TIME = 1500; // 碰撞无敌时间(ms)
  var PERFECT_WINDOW = 120;   // 完美节拍窗口(ms)
  var TRACK_HALF_WIDTH_RATIO = 0.46; // 赛道近端半宽，占屏幕宽度 46%
  var mouseSensitivity = 100; // 50~150，100 为正常响应速度

  // v2.23：评级只依据 HUD 显示的关卡通关率；达到 A（50%）即可解锁下一关。
  var OBSTACLE_BASE_SPEED = 0.00105;
  var COLLECTIBLE_BASE_SPEED = 0.00096;
  var GRADE_THRESHOLDS = { sPlus:0.86, s:0.72, a:0.50, b:0.38 };

  // 技能配置
  var SKILL_CONFIG = {
    shield: { key:'A', cd:18000, duration:5000, perfectBonus:2000, energyCost:0 },
    slow:   { key:'S', cd:15000, duration:4000, perfectBonus:1500, energyCost:0 },
    dash:   { key:'D', cd:12000, duration:2000, perfectBonus:0,    energyCost:0 },
    burst:  { key:'F', cd:0,     duration:500,  perfectBonus:0,    energyCost:100 }
  };

  // ============================================================
  // 游戏状态
  // ============================================================
  var canvas, ctx;
  var W, H;               // canvas 尺寸
  var gameRunning = false;
  var gamePaused  = false;
  var rafId = null;

  var state = null;       // 当前游戏数据对象

  function loadSelectedTalent() {
    var selected = 1;
    try { selected = parseInt(localStorage.getItem('beatrunner_talent'), 10) || 1; } catch(e) {}
    return selected >= 1 && selected <= 3 ? selected : 1;
  }

  function getSkillCooldown(skillName) {
    var baseCd = SKILL_CONFIG[skillName] ? SKILL_CONFIG[skillName].cd : 0;
    if (skillName === 'shield' && state && state.talentId === 3) return Math.max(0, baseCd - 3000);
    return baseCd;
  }

  // ============================================================
  // 初始化 Canvas
  // ============================================================
  function initCanvas() {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
  }

  function resizeCanvas() {
    W = canvas.width  = window.innerWidth;
    H = canvas.height = window.innerHeight;
  }

  // ============================================================
  // 新建游戏状态
  // ============================================================
  function createState(levelId) {
    var levelCfg = BeatLevels.getLevel(levelId);
    var bpm = BeatAudio.getLevelBPM(levelId);
    var beatMs = 60000 / bpm;
    var songInfo = BeatAudio.getSongInfo(levelId);

    return {
      levelId:    levelId,
      talentId:   loadSelectedTalent(),
      levelCfg:   levelCfg,
      bpm:        bpm,
      beatMs:     beatMs,

      // 小球
      ball: {
        x: 0.5,         // 0~1 归一化横向位置
        targetX: 0.5,   // 鼠标目标
        vx: 0,          // 速度
        trail: [],      // 拖尾粒子
        jumpRemain: 0,  // 天赋 2 自动跃迁动画剩余时间
        jumpDuration: 680,
        jumpHeight: 118
      },

      // 得分 & 进度
      score:        0,
      combo:        0,
      maxCombo:     0,
      distance:     0,   // 已行进距离(伪单位)
      totalDistance: levelCfg.duration * 8, // 目标距离
      notesCollected: 0,
      notesTotal:    0,
      perfectCount:  0,
      talentJumpCount: 0,
      lives:         3,
      energy:        0,   // 0~100
      energyScoreProgress: 0, // 每累计 100 分转化为 20 点音爆能量
      survivalScoreCarry: 0,  // 生存分的小数累计，避免高帧率下被 floor 吃掉
      mouseSensitivity: mouseSensitivity,

      // 时间
      startTime:    null,
      lastTime:     null,
      elapsed:      0,    // 游戏已进行 ms
      speedScale:   1,    // 慢拍时<1

      // 节拍
      beatCount:    0,
      lastBeatTime: 0,    // 上次强拍时间(ms, performance.now)
      nextBeatTime: 0,
      musicBeatFloat: 0,
      musicRunning: false,
      musicSection: 'INTRO',
      musicIntensity: 0.5,
      songTitle: songInfo.title,
      currentLyric: songInfo.hook,

      // 技能状态
      skills: {
        shield: { active:false, activeRemain:0, cdRemain:0 },
        slow:   { active:false, activeRemain:0, cdRemain:0 },
        dash:   { active:false, activeRemain:0, cdRemain:0 },
        burst:  { active:false, activeRemain:0, cdRemain:0 }
      },

      // 无敌
      invincible:     false,
      invincibleTimer: null,

      // 对象列表
      obstacles: [],
      collectibles: [],
      particles:  [],
      floatTexts: [],

      // 画面特效
      screenShake:  { x:0, y:0, dur:0, mag:8 },
      flashAlpha:   0,
      flashColor:   'rgba(255,0,0,',
      beatPulse:    0,     // 0~1 强拍脉冲强度
      bgBrightness: 1,
      sectionBurst: 0,     // 歌曲段落切换时的空间扩散特效

      // 随机种子（简单 LCG）
      rngSeed: Date.now(),
      rng: null,           // 下面赋值

      // 下一次障碍/道具生成的节拍编号
      nextObstacleBeat: 2,
      nextNoteBeat:     1,
      noteCollectIdx:   0, // 用于音符音效变化
    };
  }

  // 简单 LCG 随机
  function makeLCG(seed) {
    var s = seed;
    return function() {
      s = (s * 1664525 + 1013904223) & 0xffffffff;
      return (s >>> 0) / 0xffffffff;
    };
  }

  // ============================================================
  // 启动游戏
  // ============================================================
  function startLevel(levelId) {
    // 彻底清理旧游戏
    stopGame();

    state = createState(levelId);
    state.rng = makeLCG(state.rngSeed);

    gameRunning = true;
    gamePaused  = false;

    state.startTime = performance.now();
    state.lastTime  = state.startTime;
    state.nextBeatTime = state.startTime + state.beatMs;

    // 开场立即放入安全、可辨识的对象，避免第一秒只有空赛道而被误认为卡死
    seedOpeningObjects();

    // 同步绘制首帧；即使浏览器首个动画帧稍慢，也会立刻看到赛道和小球
    render();
    if (window.BeatUI) BeatUI.updateHUD(state);

    // 启动音乐
    BeatAudio.playLevelMusic(levelId, onBeat);

    // 启动游戏循环
    rafId = requestAnimationFrame(gameLoop);

    // 通知 UI
    if (window.BeatUI) BeatUI.onGameStart(levelId);
  }

  function seedOpeningObjects() {
    state.obstacles.push({
      col: 0, width: 1, z: 0.12, moving: false, moveDir: 1,
      moveT: 0, alive: true, kind: 'wall', beatNum: 0
    });
    state.collectibles.push({
      col: 2, z: 0.26, type: 'note', alive: true, phase: 0, beatNum: 0
    });
    state.collectibles.push({
      col: 4, z: 0.08, type: 'energy', alive: true, phase: Math.PI, beatNum: 0
    });
    state.notesTotal += 2;
  }

  // 停止并清理
  function stopGame() {
    gameRunning = false;
    gamePaused  = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    BeatAudio.stopMusic();

    // 清理技能定时器
    if (state) {
      if (state.invincibleTimer) clearTimeout(state.invincibleTimer);
    }
    state = null;
  }

  function pauseGame() {
    if (!gameRunning || gamePaused) return;
    gamePaused = true;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    BeatAudio.pause();
  }

  function resumeGame() {
    if (!gameRunning || !gamePaused) return;
    gamePaused = false;
    // 修正时间，防止暂停期间累计
    var now = performance.now();
    state.lastTime = now;
    // 节拍也顺延
    var elapsed_since_beat = now - state.lastBeatTime;
    if (elapsed_since_beat > state.beatMs) {
      state.lastBeatTime = now - (elapsed_since_beat % state.beatMs);
    }
    rafId = requestAnimationFrame(gameLoop);
    BeatAudio.resume();
  }

  // ============================================================
  // 游戏主循环
  // ============================================================
  function gameLoop(timestamp) {
    if (!gameRunning || gamePaused) return;

    var rawDt = Math.min(timestamp - state.lastTime, 50); // 最大50ms防卡顿
    state.lastTime = timestamp;
    state.elapsed += rawDt;

    // 慢拍时游戏世界 dt 缩放
    var dt = rawDt * state.speedScale;

    // --- 节拍检测 ---
    updateBeat(timestamp);

    // 游戏生成逻辑与音乐共用 AudioContext 时钟
    var songPosition = BeatAudio.getSongPosition();
    state.musicRunning = !!(songPosition && songPosition.running);
    if (songPosition && songPosition.running) {
      state.musicBeatFloat = songPosition.beatFloat;
      state.musicSection = songPosition.section;
      state.musicIntensity = songPosition.intensity;
      state.currentLyric = songPosition.lyric || state.currentLyric;
    }

    // --- 技能持续时间与冷却（暂停时不会偷偷流逝）---
    updateSkills(rawDt);

    // --- 生成对象 ---
    spawnObjects();

    // --- 更新小球（不受慢拍影响，保证鼠标始终跟手）---
    updateBall(rawDt);

    // --- 更新障碍物 ---
    updateObstacles(dt);

    // --- 更新道具 ---
    updateCollectibles(dt);

    // --- 碰撞检测 ---
    checkCollisions();

    // --- 更新粒子 ---
    updateParticles(dt);

    // --- 更新特效 ---
    updateEffects(dt);

    // --- 距离 & 分数 ---
    state.distance += dt * 0.008;
    state.survivalScoreCarry += dt * 0.05;
    var survivalPoints = Math.floor(state.survivalScoreCarry);
    if (survivalPoints > 0) {
      state.survivalScoreCarry -= survivalPoints;
      addScore(survivalPoints);
    }

    // --- 检查关卡结束 ---
    if (state.distance >= state.totalDistance) {
      endLevel(true);
      return;
    }

    // --- 渲染 ---
    render();

    // --- 更新 HUD ---
    if (window.BeatUI) BeatUI.updateHUD(state);

    rafId = requestAnimationFrame(gameLoop);
  }

  // ============================================================
  // 节拍检测
  // ============================================================
  function onBeat(beatCount, isStrong, musicMeta) {
    if (!state) return;
    state.beatCount = beatCount;
    state.lastBeatTime = performance.now();
    var previousSection = state.musicSection;
    if (musicMeta) {
      state.musicSection = musicMeta.section;
      state.musicIntensity = musicMeta.intensity;
      state.currentLyric = musicMeta.lyric;
      state.songTitle = musicMeta.songTitle;

      // 歌曲由主歌进入 BUILD / CHORUS / DROP 时给出明确的画面转场。
      if (beatCount > 1 && previousSection !== musicMeta.section) {
        state.sectionBurst = 1;
        spawnParticles(W * 0.5, H * 0.3, state.levelCfg.colors.track, 26);
        if (window.BeatUI && BeatUI.showSectionTransition) {
          BeatUI.showSectionTransition(musicMeta);
        }
      }
    }

    if (isStrong) {
      // 强拍脉冲
      state.beatPulse = Math.min(1.25, 0.72 + state.musicIntensity * 0.34);
      BeatAudio.playSfxBeat(true);
    }

    // UI 节拍灯
    if (window.BeatUI) {
      BeatUI.flashBeat(beatCount, isStrong);
      if (musicMeta && BeatUI.updateMusicCue) BeatUI.updateMusicCue(musicMeta, isStrong);
    }
  }

  function updateBeat(now) {
    // 强拍脉冲衰减
    if (state.beatPulse > 0) {
      state.beatPulse = Math.max(0, state.beatPulse - 0.04);
    }
  }

  // 判断当前是否在完美节拍窗口内
  function isPerfectBeat() {
    if (!state || !state.lastBeatTime) return false;
    var diff = Math.abs(performance.now() - state.lastBeatTime);
    var distanceToBeat = Math.min(diff, Math.max(0, state.beatMs - diff));
    return distanceToBeat <= PERFECT_WINDOW;
  }

  // ============================================================
  // 生成障碍物和道具
  // ============================================================
  function spawnObjects() {
    // 基于本地歌曲 Audio 时钟的整拍网格生成障碍，避免按帧随机导致脱拍。
    if (!state.musicRunning) return;
    var beatsElapsed = state.musicBeatFloat;

    // 页面切后台或设备掉帧时补齐漏掉的拍点，但每个拍点最多生成一组障碍。
    while (beatsElapsed >= state.nextObstacleBeat) {
      spawnObstacle(Math.round(state.nextObstacleBeat));
      state.nextObstacleBeat += 1; // 每拍检查一次
    }

    while (beatsElapsed >= state.nextNoteBeat) {
      spawnCollectible(Math.round(state.nextNoteBeat));
      state.nextNoteBeat += 1.5; // 每1.5拍检查一次
    }
  }

  function spawnObstacle(beatNum) {
    var obs = BeatLevels.generateObstacles(state.levelId, beatNum, state.rng, state.musicSection);
    if (!obs || obs.length === 0) return;

    var spawnZ = 0.02; // 从远处生成
    var obstacleKind = 'wall';
    // 低频加入危险地板；第二、三关再加入不可破坏的赛道缺口
    var isHighEnergySection = state.musicSection === 'BUILD' || state.musicSection === 'CHORUS' || state.musicSection === 'DROP' || state.musicSection === 'FINAL';
    if (isHighEnergySection && beatNum > 8 && beatNum % 20 === 12) obstacleKind = 'hazard';
    if (isHighEnergySection && state.levelId > 1 && beatNum > 12 && beatNum % 24 === 16) obstacleKind = 'gap';

    obs.forEach(function(o) {
      if (o.col < 0 || o.col >= TRACK_COLS) return;
      state.obstacles.push({
        col:     o.col,
        width:   o.width || 1,
        z:       spawnZ,        // 0=最远, 1=玩家脚下
        moving:  o.moving || false,
        moveDir: o.moveDir || 1,
        moveT:   0,
        alive:   true,
        kind:    obstacleKind,
        beatNum: beatNum
      });
    });
  }

  function spawnCollectible(beatNum) {
    var lvl = state.levelCfg;
    var r = state.rng();

    var musicNoteChance = Math.min(0.94, lvl.noteFreq * (0.86 + state.musicIntensity * 0.16));
    if (r > musicNoteChance) return;

    var col = Math.floor(state.rng() * TRACK_COLS);
    var isRare = (state.rng() < lvl.rareNoteFreq);
    var isEnergy = (!isRare && state.rng() < lvl.energyFreq);

    state.notesTotal++;
    state.collectibles.push({
      col: col,
      z: 0.02,
      type: isEnergy ? 'energy' : (isRare ? 'rare' : 'note'),
      alive: true,
      phase: state.rng() * Math.PI * 2, // 浮动动画相位
      beatNum: beatNum
    });
  }

  // ============================================================
  // 更新小球（鼠标控制 + 惯性）
  // ============================================================
  function updateBall(dt) {
    var ball = state.ball;
    if (ball.jumpRemain > 0) {
      ball.jumpRemain = Math.max(0, ball.jumpRemain - dt);
    }
    // 帧率无关的平滑跟随；v2 比原版约快 10%，但仍保留轻微惯性
    var response = (state.skills.dash.active ? 13 : 10.5) * (state.mouseSensitivity / 100);
    var follow = 1 - Math.exp(-response * dt / 1000);
    var previousX = ball.x;
    ball.x += (ball.targetX - ball.x) * follow;
    ball.vx = ball.x - previousX;
    ball.x = Math.max(0.05, Math.min(0.95, ball.x));

    // 拖尾
    var bPos = getBallScreenPos();
    ball.trail.unshift({ x: bPos.x, y: bPos.y, r: BALL_RADIUS * getZScale(0.85), alpha: 1 });
    if (ball.trail.length > 20) ball.trail.pop();
    ball.trail.forEach(function(t, i) {
      t.alpha = 1 - i / ball.trail.length;
    });
  }

  // 设置鼠标目标位置（0~1）
  function setMouseTarget(normalizedX) {
    if (!state) return;
    state.ball.targetX = Math.max(0.08, Math.min(0.92, normalizedX));
  }

  function setMouseSensitivity(value) {
    var next = Math.max(50, Math.min(150, Number(value) || 100));
    mouseSensitivity = next;
    if (state) state.mouseSensitivity = next;
    return next;
  }

  // ============================================================
  // 更新障碍物
  // ============================================================
  function updateObstacles(dt) {
    var speed = OBSTACLE_BASE_SPEED * state.speedScale; // v2.20：整体减速，给玩家更多反应时间
    // 第一关最慢、第二关中速、第三关最快；三关倍率均已在 v2.20 下调。
    var levelSpeedBonus = state.levelCfg.motionSpeedMultiplier || 1;
    speed *= levelSpeedBonus;
    speed *= 0.96 + state.musicIntensity * 0.06;
    // 随时间逐渐加速
    speed *= (1 + state.elapsed / 120000);

    state.obstacles = state.obstacles.filter(function(obs) {
      obs.z += speed * dt;

      // 移动障碍横向摆动
      if (obs.moving) {
        obs.moveT += dt * 0.002;
        var swing = Math.sin(obs.moveT) * 1.5;
        obs.col = Math.max(0, Math.min(TRACK_COLS - 1, obs.col + swing * 0.02));
      }

      return obs.z < 1.1 && obs.alive;
    });
  }

  // ============================================================
  // 更新道具
  // ============================================================
  function updateCollectibles(dt) {
    var speed = COLLECTIBLE_BASE_SPEED * state.speedScale; // 与障碍同步减速，保持收集节奏一致
    var levelSpeedBonus = state.levelCfg.motionSpeedMultiplier || 1;
    speed *= levelSpeedBonus;
    speed *= 0.96 + state.musicIntensity * 0.06;
    speed *= (1 + state.elapsed / 120000);

    state.collectibles = state.collectibles.filter(function(c) {
      c.z += speed * dt;
      c.phase += dt * 0.003;
      return c.z < 1.1 && c.alive;
    });
  }

  // ============================================================
  // 碰撞检测
  // ============================================================
  function checkCollisions() {
    var ball = state.ball;
    var bx = ball.x; // 0~1
    var bz = 0.85;   // 小球固定在 z=0.85 的位置

    // 检查障碍物
    state.obstacles.forEach(function(obs) {
      if (!obs.alive) return;
      var zDiff = Math.abs(obs.z - bz);
      if (zDiff > 0.08) return;

      // 计算障碍物在 0~1 空间的横向范围
      var colW = 1 / TRACK_COLS;
      var obsLeft  = obs.col * colW;
      var obsRight = (obs.col + (obs.width || 1)) * colW;
      // 小球半径在逻辑坐标中
      var ballHalfW = 0.04;

      if (bx + ballHalfW > obsLeft + 0.02 && bx - ballHalfW < obsRight - 0.02) {
        // 冲刺和碰撞后的短暂无敌可以安全穿过，同时仍允许收集音符
        if (state.invincible || state.skills.dash.active) {
          obs.alive = false;
          if (state.skills.dash.active) {
            spawnParticles(getBallScreenPos().x, getBallScreenPos().y, '#ff8c00', 8);
          }
          return;
        }

        // 已经处于自动跃迁过程时，可以越过同一组普通障碍。
        if (state.ball.jumpRemain > 0 && obs.kind !== 'gap') {
          obs.alive = false;
          return;
        }

        // 缺口代表掉出赛道，不能被护盾或自动跃迁抵挡。
        if (obs.kind === 'gap') {
          state.lives = 0;
          hitObstacle(obs);
          return;
        }

        // 天赋 2：真正发生普通碰撞前掷一次 20% 概率，成功则播放跃起动画并免除本次伤害。
        if (state.talentId === 2 && state.rng() < 0.20) {
          triggerTalentJump(obs);
          return;
        }

        // 音盾在整个生效时间内免疫普通碰撞伤害，不再格挡一次就消失
        if (state.skills.shield.active) {
          obs.alive = false;
          spawnParticles(getBallScreenPos().x, getBallScreenPos().y, '#00d4ff', 25);
          BeatAudio.playSfxShield();
          triggerFlash('rgba(0,212,255,', 0.18);
          addFloatText('音盾格挡', getBallScreenPos().x, getBallScreenPos().y - 28, '#70f4ff');
          return;
        }
        hitObstacle(obs);
      }
    });

    // 检查道具
    state.collectibles.forEach(function(c) {
      if (!c.alive) return;
      var zDiff = Math.abs(c.z - bz);
      if (zDiff > 0.08) return;

      var colW = 1 / TRACK_COLS;
      var cx = (c.col + 0.5) * colW;
      var dist = Math.abs(bx - cx);
      if (dist < 0.1) {
        collectItem(c);
      }
    });
  }

  function triggerTalentJump(obs) {
    obs.alive = false;
    state.ball.jumpRemain = state.ball.jumpDuration;
    state.talentJumpCount++;
    var bp = getBallScreenPos();
    spawnParticles(bp.x, bp.y, '#39ff8a', 24);
    triggerFlash('rgba(57,255,138,', 0.22);
    addFloatText('本能跃迁 · 20%触发', bp.x, bp.y - 34, '#72ffad');
    BeatAudio.playSfxDash();
  }

  function hitObstacle(obs) {
    obs.alive = false;
    if (obs.kind !== 'gap') state.lives--;
    state.combo = 0;

    // 特效
    triggerScreenShake(8, 400);
    triggerFlash('rgba(255,0,0,', 0.5);
    var bp = getBallScreenPos();
    spawnParticles(bp.x, bp.y, '#ff2d78', 30);
    BeatAudio.playSfxHit();
    BeatAudio.setPerformanceIntensity(0);
    BeatAudio.duckMusic();

    if (window.BeatUI) BeatUI.updateHUD(state);

    if (state.lives <= 0) {
      endLevel(false);
      return;
    }

    // 短暂无敌
    state.invincible = true;
    if (state.invincibleTimer) clearTimeout(state.invincibleTimer);
    state.invincibleTimer = setTimeout(function() {
      state.invincible = false;
    }, INVINCIBLE_TIME);
  }

  function collectItem(c) {
    c.alive = false;
    var points = 0;
    var color = '#39ff14';

    if (c.type === 'energy') {
      grantEnergy(35);
      points = 50;
      color = '#ff8c00';
      spawnParticles(getCollectibleScreenPos(c).x, getCollectibleScreenPos(c).y, color, 12);
    } else if (c.type === 'rare') {
      points = 300;
      color = '#ffd700';
      state.notesCollected++;
      BeatAudio.playSfxCollectRare();
      spawnParticles(getCollectibleScreenPos(c).x, getCollectibleScreenPos(c).y, color, 20);
    } else {
      points = 100;
      state.notesCollected++;
      BeatAudio.playSfxCollect(state.noteCollectIdx++);
      spawnParticles(getCollectibleScreenPos(c).x, getCollectibleScreenPos(c).y, color, 10);
    }

    // 冲刺加成
    if (state.skills.dash.active) points *= 2;

    // Combo
    state.combo++;
    if (state.combo > state.maxCombo) state.maxCombo = state.combo;
    BeatAudio.setPerformanceIntensity(state.combo);

    // 能量补充（连击）
    if (state.combo % 5 === 0) {
      grantEnergy(10);
    }

    var gainedPoints = addScore(points);

    // 浮动文字显示最终实际入账分数（包含冲刺与天赋倍率）
    var sp = getCollectibleScreenPos(c);
    addFloatText('+' + gainedPoints, sp.x, sp.y, color);
  }

  function grantEnergy(amount) {
    state.energy = Math.min(100, state.energy + amount);
    // 能量已满时不储存隐藏积分，释放 F 后从 0 重新累计
    if (state.energy >= 100) state.energyScoreProgress = 0;
  }

  // 所有得分统一走这里：每累计 100 分，音爆能量增加 20%
  function addScore(points) {
    var base = Math.max(0, Math.floor(points || 0));
    if (base <= 0) return 0;
    var multiplier = state.talentId === 1 ? 2 : 1;
    var gained = base * multiplier;
    state.score += gained;

    if (state.energy < 100) {
      state.energyScoreProgress += gained;
      while (state.energyScoreProgress >= 100 && state.energy < 100) {
        state.energyScoreProgress -= 100;
        state.energy = Math.min(100, state.energy + 20);
      }
      if (state.energy >= 100) state.energyScoreProgress = 0;
    }
    return gained;
  }

  // ============================================================
  // 技能系统
  // ============================================================
  function activateSkill(skillName) {
    if (!state || !gameRunning || gamePaused) return false;
    var sk = state.skills[skillName];
    var cfg = SKILL_CONFIG[skillName];
    if (!cfg) return false;

    // 技能生效或冷却期间都不能再次触发，避免按住按键刷新持续时间
    if (sk.active || sk.cdRemain > 0) {
      BeatAudio.playSfxInvalid();
      if (window.BeatUI) BeatUI.flashSkillInvalid(skillName);
      return false;
    }

    // 音爆需要满能量
    if (skillName === 'burst') {
      if (state.energy < 100) {
        BeatAudio.playSfxInvalid();
        if (window.BeatUI) BeatUI.flashSkillInvalid(skillName);
        return false;
      }
      state.energy = 0;
      state.energyScoreProgress = 0;
    }

    // 成功释放的同一帧立刻进入冷却；技能效果仍按原时长独立运行
    if (cfg.cd > 0) {
      sk.cdRemain = getSkillCooldown(skillName);
    }

    // 完美节拍判定
    var perfect = isPerfectBeat();
    var duration = cfg.duration + (perfect ? cfg.perfectBonus : 0);

    if (perfect) {
      var perfectPoints = addScore(500);
      state.perfectCount++;
      BeatAudio.playSfxPerfect();
      triggerFlash('rgba(255,215,0,', 0.35);
      addFloatText('完美节拍! +' + perfectPoints, W/2, H * 0.4, '#ffd700');
    }

    sk.active = true;

    // 技能具体效果
    applySkillEffect(skillName, duration, perfect);
    if (window.BeatUI) BeatUI.onSkillActivate(skillName);

    // 触发音效
    var sfxMap = { shield: 'Shield', slow: 'Slow', dash: 'Dash', burst: 'Burst' };
    BeatAudio['playSfx' + sfxMap[skillName]]();

    return true;
  }

  function applySkillEffect(skillName, duration, perfect) {
    var sk = state.skills[skillName];
    var cfg = SKILL_CONFIG[skillName];

    if (skillName === 'slow') {
      state.speedScale = 0.4;
      spawnParticles(W/2, H/2, '#b455ff', 30);
    } else if (skillName === 'dash') {
      spawnParticles(getBallScreenPos().x, getBallScreenPos().y, '#ff8c00', 25);
      if (perfect) {
        // 更强拖尾：不做额外处理，通过 render 判断
      }
    } else if (skillName === 'burst') {
      triggerBurst(perfect);
    }

    sk.activeRemain = duration;
  }

  function updateSkills(dt) {
    Object.keys(state.skills).forEach(function(skillName) {
      var sk = state.skills[skillName];
      // 技能持续时间与冷却时间独立倒计时
      if (sk.active) {
        sk.activeRemain = Math.max(0, sk.activeRemain - dt);
        if (sk.activeRemain <= 0) deactivateSkill(skillName);
      }
      if (sk.cdRemain > 0) {
        sk.cdRemain = Math.max(0, sk.cdRemain - dt);
      }
    });
  }

  function deactivateSkill(skillName) {
    if (!state) return;
    var sk = state.skills[skillName];
    sk.active = false;
    sk.activeRemain = 0;

    if (skillName === 'slow') {
      state.speedScale = 1;
    }

    if (window.BeatUI) BeatUI.onSkillDeactivate(skillName);
  }

  // 音爆效果：摧毁附近障碍
  function triggerBurst(perfect) {
    var bp = getBallScreenPos();
    var radius = perfect ? 0.3 : 0.22; // 逻辑空间半径
    var bx = state.ball.x;

    state.obstacles.forEach(function(obs) {
      if (!obs.alive) return;
      if (obs.kind === 'gap') return; // 音爆不能修复赛道缺口
      var colW = 1 / TRACK_COLS;
      var ox = (obs.col + 0.5) * colW;
      var dist2d = Math.sqrt(
        Math.pow((bx - ox) * 2, 2) +
        Math.pow((0.85 - obs.z), 2)
      );
      if (dist2d < radius) {
        obs.alive = false;
        spawnParticles(
          getObstacleScreenPos(obs).x,
          getObstacleScreenPos(obs).y,
          '#ff8c00', 15
        );
      }
    });

    // 波形扩散粒子
    for (var i = 0; i < 40; i++) {
      var angle = (i / 40) * Math.PI * 2;
      var px = bp.x + Math.cos(angle) * (perfect ? 200 : 150);
      var py = bp.y + Math.sin(angle) * (perfect ? 200 : 150) * 0.4;
      state.particles.push({
        x: bp.x, y: bp.y,
        vx: Math.cos(angle) * 6,
        vy: Math.sin(angle) * 2.5,
        r: 3 + Math.random() * 4,
        alpha: 1,
        color: perfect ? '#ffd700' : '#ff8c00',
        decay: 0.03,
        gravity: 0
      });
    }

    if (perfect) {
      triggerFlash('rgba(255,215,0,', 0.6);
    } else {
      triggerFlash('rgba(255,140,0,', 0.4);
    }
  }

  // ============================================================
  // 粒子系统
  // ============================================================
  function spawnParticles(x, y, color, count) {
    for (var i = 0; i < count; i++) {
      var angle = Math.random() * Math.PI * 2;
      var speed = 1 + Math.random() * 5;
      state.particles.push({
        x: x, y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2,
        r: 2 + Math.random() * 4,
        alpha: 1,
        color: color,
        decay: 0.02 + Math.random() * 0.03,
        gravity: 0.1
      });
    }
  }

  function updateParticles(dt) {
    state.particles = state.particles.filter(function(p) {
      p.x += p.vx * dt * 0.1;
      p.y += p.vy * dt * 0.1;
      p.vy += p.gravity;
      p.alpha -= p.decay * dt * 0.1;
      p.r *= 0.995;
      return p.alpha > 0.01;
    });
  }

  // 浮动文字
  function addFloatText(text, x, y, color) {
    state.floatTexts.push({
      text: text, x: x, y: y,
      color: color || '#fff',
      alpha: 1,
      vy: -1.5,
      life: 0
    });
  }

  function updateEffects(dt) {
    // 屏幕震动
    if (state.screenShake.dur > 0) {
      state.screenShake.dur -= dt;
      var mag = (state.screenShake.dur / 400) * state.screenShake.mag;
      state.screenShake.x = (Math.random() - 0.5) * mag;
      state.screenShake.y = (Math.random() - 0.5) * mag;
    } else {
      state.screenShake.x = 0;
      state.screenShake.y = 0;
    }

    // 红色闪光
    if (state.flashAlpha > 0) {
      state.flashAlpha -= 0.03 * dt * 0.1;
    }

    if (state.sectionBurst > 0) {
      state.sectionBurst = Math.max(0, state.sectionBurst - dt * 0.00115);
    }

    // 浮动文字
    state.floatTexts = state.floatTexts.filter(function(ft) {
      ft.y += ft.vy * dt * 0.1;
      ft.alpha -= 0.015 * dt * 0.1;
      return ft.alpha > 0.01;
    });
  }

  function triggerScreenShake(mag, dur) {
    state.screenShake.mag = mag;
    state.screenShake.dur = dur;
  }

  function triggerFlash(colorPrefix, alpha) {
    state.flashColor  = colorPrefix;
    state.flashAlpha  = alpha;
  }

  // ============================================================
  // 坐标转换
  // ============================================================

  // 伪3D投影：z=0 最远(消失点), z=1 玩家位置
  // 返回屏幕坐标
  function project(normX, z) {
    var vanishX = W * 0.5;    // 消失点 X
    var vanishY = H * 0.28;   // 消失点 Y
    var floorY  = H * 0.9;    // 赛道近端 Y
    var trackHalfW = W * TRACK_HALF_WIDTH_RATIO;

    var t = Math.pow(z, 1.6); // 非线性透视
    var screenY = vanishY + (floorY - vanishY) * t;
    var scale   = t;
    var laneW   = trackHalfW * 2 * scale;
    var trackLeft = vanishX - laneW * 0.5;
    var screenX = trackLeft + normX * laneW;

    return { x: screenX, y: screenY, scale: scale };
  }

  function getZScale(z) {
    return Math.pow(z, 1.6);
  }

  // 小球屏幕位置
  function getBallScreenPos() {
    var pos = project(state.ball.x, 0.85);
    if (state.ball.jumpRemain > 0) {
      var progress = 1 - state.ball.jumpRemain / state.ball.jumpDuration;
      pos.y -= Math.sin(Math.PI * Math.max(0, Math.min(1, progress))) * state.ball.jumpHeight;
    }
    return pos;
  }

  // 障碍物中心屏幕位置
  function getObstacleScreenPos(obs) {
    var colW = 1 / TRACK_COLS;
    var cx = (obs.col + 0.5 * (obs.width || 1)) * colW;
    return project(cx, obs.z);
  }

  // 道具屏幕位置
  function getCollectibleScreenPos(c) {
    var colW = 1 / TRACK_COLS;
    var cx = (c.col + 0.5) * colW;
    return project(cx, c.z);
  }

  // ============================================================
  // 关卡结束
  // ============================================================
  function endLevel(win) {
    gameRunning = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }

    // 与 HUD 完全一致：先四舍五入为界面显示的整数百分比，再据此评级。
    var rawCompletion = state.totalDistance > 0 ? (state.distance / state.totalDistance) * 100 : 0;
    var completionPercent = Math.max(0, Math.min(100, Math.round(rawCompletion)));
    var grade = calcGradeFromPercent(completionPercent);
    var passed = isPassingGrade(grade);

    if (passed) {
      BeatAudio.playSfxWin();
      BeatLevels.saveProgress(state.levelId, state.score, grade, completionPercent);
    } else {
      BeatAudio.playSfxFail();
    }

    BeatAudio.stopMusic();

    var result = {
      win: win,
      passed: passed,
      completionPercent: completionPercent,
      score: state.score,
      maxCombo: state.maxCombo,
      notesCollected: state.notesCollected,
      notesTotal: state.notesTotal,
      lives: state.lives,
      perfectCount: state.perfectCount,
      talentId: state.talentId,
      talentJumpCount: state.talentJumpCount,
      grade: grade,
      levelId: state.levelId
    };

    if (window.BeatUI) BeatUI.onLevelEnd(result);
  }

  function calcGradeFromPercent(completionPercent) {
    var ratio = Math.max(0, Math.min(100, Number(completionPercent) || 0)) / 100;
    if (ratio >= GRADE_THRESHOLDS.sPlus) return 'S+';
    if (ratio >= GRADE_THRESHOLDS.s) return 'S';
    if (ratio >= GRADE_THRESHOLDS.a) return 'A';
    if (ratio >= GRADE_THRESHOLDS.b) return 'B';
    return 'C';
  }

  function isPassingGrade(grade) {
    return grade === 'A' || grade === 'S' || grade === 'S+';
  }

  // ============================================================
  // 渲染主函数
  // ============================================================
  function render() {
    ctx.save();

    // 屏幕震动
    if (state.screenShake.dur > 0) {
      ctx.translate(state.screenShake.x, state.screenShake.y);
    }

    // 清空
    ctx.clearRect(-20, -20, W + 40, H + 40);

    // 背景
    drawBackground();

    // 高能段落的纵深速度线
    drawSpeedLines();

    // 赛道
    drawTrack();

    // 网格/光线
    drawTrackGrid();

    // 强拍从远处沿赛道扩散
    drawBeatWave();

    // 道具
    drawCollectibles();

    // 障碍物
    drawObstacles();

    // 小球
    drawBall();

    // 粒子
    drawParticles();

    // 浮动文字
    drawFloatTexts();

    // 闪光覆盖
    if (state.flashAlpha > 0.01) {
      ctx.fillStyle = state.flashColor + state.flashAlpha.toFixed(2) + ')';
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }

    ctx.restore();
  }

  // ============================================================
  // 背景绘制
  // ============================================================
  function drawBackground() {
    var lv = state.levelCfg;
    var pulse = state.beatPulse;

    // 渐变背景
    var grad = ctx.createRadialGradient(W/2, H*0.3, 0, W/2, H*0.3, H);
    var alpha1 = (0.15 + pulse * 0.12);
    // trackGlow 本身是 rgba 格式，直接替换透明度
    var glowBase = lv.colors.trackGlow.replace(/[\d.]+\)$/, alpha1.toFixed(2) + ')');
    grad.addColorStop(0, glowBase);
    grad.addColorStop(0.4, lv.colors.bg2);
    grad.addColorStop(1, lv.colors.bg1);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // 所有关卡都保留轻量空间粒子，第三关密度更高。
    drawStars();

    // 消失点处的均衡器跟随歌曲能量和强拍起伏。
    drawEqualizerHorizon();

    // 侧面霓虹灯（第二关）
    if (state.levelId === 2) {
      drawNeonSideLines();
    }
  }

  function drawStars() {
    var count = state.levelId === 3 ? 68 : (state.levelId === 2 ? 48 : 36);
    var lv = state.levelCfg;
    var drift = state.elapsed * (0.003 + state.musicIntensity * 0.0015);
    for (var i = 0; i < count; i++) {
      var sx = ((i * 137.5 + drift * (1 + i % 3)) % W);
      var sy = ((i * 73.1) % (H * 0.5));
      var sr = 0.5 + (i % 3) * 0.5;
      var alpha = 0.12 + (i % 5) * 0.055 + state.beatPulse * 0.08;
      ctx.fillStyle = i % 7 === 0
        ? hexToRgba(lv.colors.track, alpha)
        : 'rgba(255,255,255,' + alpha.toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawEqualizerHorizon() {
    var lv = state.levelCfg;
    var baseY = H * 0.283;
    var count = W < 700 ? 22 : 34;
    var fullWidth = Math.min(W * 0.72, 920);
    var barGap = fullWidth / count;
    var startX = W * 0.5 - fullWidth * 0.5;
    var energy = Math.max(0.45, state.musicIntensity);

    ctx.save();
    ctx.shadowColor = lv.colors.track;
    ctx.shadowBlur = 7 + state.beatPulse * 12;
    for (var i = 0; i < count; i++) {
      var wave = (Math.sin(state.elapsed * 0.009 + i * 1.47) + 1) * 0.5;
      var centerFalloff = 1 - Math.abs(i - count / 2) / (count / 2);
      var height = 2 + wave * (5 + energy * 10) + state.beatPulse * centerFalloff * 18;
      var alpha = 0.08 + centerFalloff * 0.16 + state.beatPulse * 0.08;
      ctx.fillStyle = hexToRgba(lv.colors.track, alpha);
      ctx.fillRect(startX + i * barGap, baseY - height, Math.max(1, barGap * 0.42), height);
      ctx.globalAlpha = 0.35;
      ctx.fillRect(startX + i * barGap, baseY + 2, Math.max(1, barGap * 0.42), height * 0.35);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawSpeedLines() {
    var dashBoost = state.skills.dash.active ? 0.95 : 0;
    var force = Math.max(0, state.musicIntensity - 0.82) + dashBoost;
    if (force <= 0.03) return;

    var lv = state.levelCfg;
    var vx = W * 0.5;
    var vy = H * 0.28;
    var count = W < 700 ? 12 : 20;
    var phase = state.elapsed * (0.0007 + force * 0.00045);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = lv.colors.track;
    ctx.shadowBlur = state.skills.dash.active ? 10 : 4;
    for (var i = 0; i < count; i++) {
      var angle = (i / count) * Math.PI * 2 + 0.17;
      var travel = (phase * (1 + i % 4 * 0.17) + i * 0.113) % 1;
      var inner = 70 + travel * Math.max(W, H) * 0.48;
      var length = (18 + force * 52) * (0.45 + travel);
      var x1 = vx + Math.cos(angle) * inner;
      var y1 = vy + Math.sin(angle) * inner * 0.68;
      var x2 = vx + Math.cos(angle) * (inner + length);
      var y2 = vy + Math.sin(angle) * (inner + length) * 0.68;
      ctx.strokeStyle = hexToRgba(lv.colors.track, Math.min(0.42, 0.05 + force * 0.18) * travel);
      ctx.lineWidth = state.skills.dash.active ? 2.2 : 1;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBeatWave() {
    var pulse = Math.max(state.beatPulse, state.sectionBurst);
    if (pulse <= 0.025) return;
    var lv = state.levelCfg;
    var waveAge = 1 - Math.min(1, pulse);

    ctx.save();
    ctx.lineWidth = 1.5 + pulse * 1.5;
    ctx.shadowColor = lv.colors.track;
    ctx.shadowBlur = 10 + pulse * 15;
    for (var i = 0; i < 3; i++) {
      var z = Math.min(0.93, 0.12 + waveAge * 0.66 + i * 0.11);
      var p = project(0.5, z);
      var halfW = W * TRACK_HALF_WIDTH_RATIO * getZScale(z);
      ctx.globalAlpha = Math.max(0, pulse * (0.42 - i * 0.1));
      ctx.strokeStyle = i === 0 ? '#ffffff' : lv.colors.track;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, Math.max(8, halfW), Math.max(2, halfW * 0.075), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawNeonSideLines() {
    var pulse = state.beatPulse;
    var alpha = 0.3 + pulse * 0.5;
    var lv = state.levelCfg;

    // 左侧竖线
    ctx.strokeStyle = 'rgba(255,45,120,' + alpha + ')';
    ctx.lineWidth = 2;
    for (var i = 0; i < 5; i++) {
      var x = (i * 0.18) * W * 0.2;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    // 右侧竖线
    for (var i = 0; i < 5; i++) {
      var x = W - (i * 0.18) * W * 0.2;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
  }

  // ============================================================
  // 赛道绘制
  // ============================================================
  function drawTrack() {
    var lv = state.levelCfg;
    var pulse = state.beatPulse;

    // 赛道两侧边界（从消失点向下延伸）
    var vanishX = W * 0.5;
    var vanishY = H * 0.28;
    var floorY  = H * 0.9;
    var trackHalfW = W * TRACK_HALF_WIDTH_RATIO;

    var leftTop  = { x: vanishX, y: vanishY };
    var rightTop = { x: vanishX, y: vanishY };
    var leftBot  = { x: vanishX - trackHalfW, y: floorY };
    var rightBot = { x: vanishX + trackHalfW, y: floorY };

    // 赛道地面渐变
    var trackGrad = ctx.createLinearGradient(0, vanishY, 0, floorY);
    trackGrad.addColorStop(0, 'rgba(0,0,0,0)');
    trackGrad.addColorStop(0.5, hexToRgba(lv.colors.track, 0.04 + pulse * 0.06));
    trackGrad.addColorStop(1, hexToRgba(lv.colors.track, 0.12 + pulse * 0.1));
    ctx.fillStyle = trackGrad;
    ctx.beginPath();
    ctx.moveTo(leftTop.x, leftTop.y);
    ctx.lineTo(rightTop.x, rightTop.y);
    ctx.lineTo(rightBot.x, rightBot.y);
    ctx.lineTo(leftBot.x,  leftBot.y);
    ctx.closePath();
    ctx.fill();

    // 每条车道铺一层很淡的能量带，高能段落和 Combo 越高越明显。
    var laneEnergy = Math.max(0, state.musicIntensity - 0.45) + Math.min(0.35, state.combo * 0.008);
    for (var lane = 0; lane < TRACK_COLS; lane++) {
      var laneLeftFar = project(lane / TRACK_COLS, 0.04);
      var laneRightFar = project((lane + 1) / TRACK_COLS, 0.04);
      var laneLeftNear = project(lane / TRACK_COLS, 0.99);
      var laneRightNear = project((lane + 1) / TRACK_COLS, 0.99);
      ctx.fillStyle = hexToRgba(lv.colors.track, (0.008 + laneEnergy * (lane % 2 ? 0.017 : 0.029)));
      ctx.beginPath();
      ctx.moveTo(laneLeftFar.x, laneLeftFar.y);
      ctx.lineTo(laneRightFar.x, laneRightFar.y);
      ctx.lineTo(laneRightNear.x, laneRightNear.y);
      ctx.lineTo(laneLeftNear.x, laneLeftNear.y);
      ctx.closePath();
      ctx.fill();
    }

    // 赛道边线发光
    var glowAlpha = 0.6 + pulse * 0.4;
    ctx.shadowColor = lv.colors.track;
    ctx.shadowBlur  = 10 + pulse * 20;
    ctx.strokeStyle = hexToRgba(lv.colors.track, glowAlpha);
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(leftTop.x,  leftTop.y);
    ctx.lineTo(leftBot.x,  leftBot.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(rightTop.x, rightTop.y);
    ctx.lineTo(rightBot.x, rightBot.y);
    ctx.stroke();

    ctx.shadowBlur = 0;
  }

  // 赛道网格线（向前移动效果）
  function drawTrackGrid() {
    var lv = state.levelCfg;
    var vanishX = W * 0.5;
    var vanishY = H * 0.28;
    var floorY  = H * 0.9;
    var trackHalfW = W * TRACK_HALF_WIDTH_RATIO;

    // 横向网格（随时间滚动）
    var gridCount = 10;
    var scroll = (state.elapsed * 0.0006 * state.speedScale) % 1;

    ctx.strokeStyle = hexToRgba(lv.colors.track, 0.15);
    ctx.lineWidth = 1;

    for (var i = 0; i <= gridCount; i++) {
      var t = Math.pow((i / gridCount + scroll) % 1, 1.6);
      if (t < 0.01) continue;
      var y = vanishY + (floorY - vanishY) * t;
      var hw = trackHalfW * t;
      ctx.beginPath();
      ctx.moveTo(vanishX - hw, y);
      ctx.lineTo(vanishX + hw, y);
      ctx.stroke();
    }

    // 纵向分隔线
    ctx.strokeStyle = hexToRgba(lv.colors.track, 0.10);
    for (var col = 1; col < TRACK_COLS; col++) {
      var normX = col / TRACK_COLS;
      var pTop = project(normX, 0);
      var pBot = project(normX, 1);
      ctx.beginPath();
      ctx.moveTo(pTop.x, pTop.y);
      ctx.lineTo(pBot.x, pBot.y);
      ctx.stroke();
    }
  }

  // ============================================================
  // 障碍物绘制
  // ============================================================
  function drawObstacles() {
    var lv = state.levelCfg;

    // 按 z 排序（远的先画）
    var sorted = state.obstacles.slice().sort(function(a,b){ return a.z - b.z; });

    sorted.forEach(function(obs) {
      if (!obs.alive) return;
      var colW = 1 / TRACK_COLS;
      var obsWidth = (obs.width || 1) * colW;
      var left  = project(obs.col * colW,           obs.z);
      var right = project((obs.col + (obs.width||1)) * colW, obs.z);
      var pz = obs.z;
      var h = Math.max(6, 40 * getZScale(pz));
      var w = right.x - left.x;

      // 赛道缺口与危险地板采用贴地透视绘制
      if (obs.kind === 'gap' || obs.kind === 'hazard') {
        var nearZ = Math.min(1.08, obs.z + 0.13);
        var nearLeft = project(obs.col * colW, nearZ);
        var nearRight = project((obs.col + (obs.width || 1)) * colW, nearZ);
        ctx.save();
        ctx.fillStyle = obs.kind === 'gap' ? '#010106' : 'rgba(255,116,36,0.58)';
        ctx.strokeStyle = obs.kind === 'gap' ? '#ff2d78' : '#ffb12d';
        ctx.shadowColor = ctx.strokeStyle;
        ctx.shadowBlur = 12 + state.beatPulse * 10;
        ctx.lineWidth = Math.max(1, getZScale(obs.z) * 3);
        ctx.beginPath();
        ctx.moveTo(left.x, left.y);
        ctx.lineTo(right.x, right.y);
        ctx.lineTo(nearRight.x, nearRight.y);
        ctx.lineTo(nearLeft.x, nearLeft.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (obs.kind === 'hazard') {
          ctx.globalAlpha = 0.7;
          ctx.beginPath();
          ctx.moveTo((left.x + nearLeft.x) / 2, (left.y + nearLeft.y) / 2);
          ctx.lineTo((right.x + nearRight.x) / 2, (right.y + nearRight.y) / 2);
          ctx.stroke();
        }
        ctx.restore();
        return;
      }

      // 障碍物矩形
      ctx.save();
      ctx.shadowColor = lv.colors.obstacle;
      ctx.shadowBlur  = 8 + state.beatPulse * 12;
      ctx.fillStyle   = lv.colors.obstacle;
      ctx.globalAlpha = 0.85 + state.beatPulse * 0.15;
      ctx.fillRect(left.x, left.y - h, w, h);

      // 顶部高亮
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(left.x, left.y - h, w, 3);
      ctx.restore();

      // 移动障碍额外标记
      if (obs.moving) {
        ctx.save();
        ctx.strokeStyle = '#ffd700';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(left.x + 1, left.y - h + 1, w - 2, h - 2);
        ctx.restore();
      }
    });
  }

  // ============================================================
  // 道具绘制
  // ============================================================
  function drawCollectibles() {
    var lv = state.levelCfg;

    state.collectibles.forEach(function(c) {
      if (!c.alive) return;
      var p = getCollectibleScreenPos(c);
      var r = Math.max(5, 14 * getZScale(c.z));
      var bob = Math.sin(c.phase) * r * 0.3;

      ctx.save();
      if (c.type === 'energy') {
        // 能量道具：橙色菱形
        ctx.shadowColor = '#ff8c00';
        ctx.shadowBlur  = 12;
        ctx.fillStyle   = '#ff8c00';
        ctx.beginPath();
        ctx.save(); ctx.translate(p.x, p.y + bob); ctx.rotate(Math.PI/4);
        ctx.fillRect(-r*0.7, -r*0.7, r*1.4, r*1.4);
        ctx.restore();
      } else if (c.type === 'rare') {
        // 稀有音符：金色五角星形
        ctx.shadowColor = '#ffd700';
        ctx.shadowBlur  = 18;
        drawStar(ctx, p.x, p.y + bob, r * 1.2, r * 0.5, 5, '#ffd700');
      } else {
        // 普通音符：绿色圆形 + 音符符号
        ctx.shadowColor = lv.colors.noteColor;
        ctx.shadowBlur  = 10;
        ctx.strokeStyle = lv.colors.noteColor;
        ctx.lineWidth   = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y + bob, r, 0, Math.PI * 2);
        ctx.stroke();
        // 音符点
        ctx.fillStyle = lv.colors.noteColor;
        ctx.beginPath();
        ctx.arc(p.x, p.y + bob, r * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
  }

  function drawStar(ctx, cx, cy, outerR, innerR, points, color) {
    ctx.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var angle = (i * Math.PI / points) - Math.PI / 2;
      var r = (i % 2 === 0) ? outerR : innerR;
      var x = cx + Math.cos(angle) * r;
      var y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  // ============================================================
  // 小球绘制
  // ============================================================
  function drawBall() {
    var lv = state.levelCfg;
    var bp = getBallScreenPos();
    var r = BALL_RADIUS * getZScale(0.85);
    var isDash = state.skills.dash.active;
    var isShield = state.skills.shield.active;
    var isInvincible = state.invincible;
    var isTalentJump = state.ball.jumpRemain > 0;

    // 无敌闪烁
    if (isInvincible && Math.floor(state.elapsed / 100) % 2 === 0) return;

    ctx.save();

    // 连续光带让横向位移更有速度感；冲刺时加粗并切换为金色。
    if (state.ball.trail.length > 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = isDash ? 'rgba(255,178,55,0.66)' : hexToRgba(lv.colors.ballColor, 0.36);
      ctx.shadowColor = isDash ? '#ffb237' : lv.colors.ballColor;
      ctx.shadowBlur = isDash ? 26 : 13;
      ctx.lineWidth = isDash ? 8 : (3 + Math.min(3, state.combo * 0.08));
      ctx.beginPath();
      for (var ti = state.ball.trail.length - 1; ti >= 0; ti--) {
        var trailPoint = state.ball.trail[ti];
        if (ti === state.ball.trail.length - 1) ctx.moveTo(trailPoint.x, trailPoint.y);
        else ctx.lineTo(trailPoint.x, trailPoint.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 拖尾
    state.ball.trail.forEach(function(t, i) {
      var trailR = t.r * (1 - i / state.ball.trail.length) * 0.7;
      var trailAlpha = t.alpha * 0.4;
      if (isDash) trailAlpha *= 2;
      ctx.globalAlpha = trailAlpha;
      ctx.shadowColor = lv.colors.ballColor;
      ctx.shadowBlur  = isDash ? 20 : 8;
      ctx.fillStyle   = isDash ? '#ff8c00' : lv.colors.ballColor;
      ctx.beginPath();
      ctx.arc(t.x, t.y, Math.max(2, trailR), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // 自动跃迁时增加绿色弧形轨迹，明确表现小球正在跳过障碍。
    if (isTalentJump) {
      ctx.save();
      ctx.strokeStyle = 'rgba(57,255,138,.78)';
      ctx.shadowColor = '#39ff8a';
      ctx.shadowBlur = 18;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y + r * 1.7, r * 1.45, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
      ctx.restore();
    }

    // 音盾光环
    if (isShield) {
      var shieldPulse = 0.8 + 0.2 * Math.sin(state.elapsed * 0.01);
      ctx.shadowColor = '#00d4ff';
      ctx.shadowBlur  = 30;
      ctx.strokeStyle = 'rgba(0,212,255,' + (0.5 * shieldPulse) + ')';
      ctx.lineWidth   = 3;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, r + 14, 0, Math.PI * 2);
      ctx.stroke();

      // 三个旋转节点持续提示“音盾正在生效”。
      for (var si = 0; si < 3; si++) {
        var shieldAngle = state.elapsed * 0.0036 + si * Math.PI * 2 / 3;
        var orbitR = r + 14;
        ctx.fillStyle = si === 0 ? '#ffffff' : '#5cecff';
        ctx.beginPath();
        ctx.arc(bp.x + Math.cos(shieldAngle) * orbitR,
                bp.y + Math.sin(shieldAngle) * orbitR,
                si === 0 ? 3.4 : 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 小球主体
    var ballGrad = ctx.createRadialGradient(
      bp.x - r*0.3, bp.y - r*0.3, r*0.1,
      bp.x, bp.y, r
    );
    var ballColor = isDash ? '#ff8c00' : (isTalentJump ? '#39ff8a' : lv.colors.ballColor);
    ballGrad.addColorStop(0, '#ffffff');
    ballGrad.addColorStop(0.3, ballColor);
    ballGrad.addColorStop(1, hexToRgba(ballColor, 0.4));

    ctx.shadowColor = ballColor;
    ctx.shadowBlur  = isDash ? 40 : 20;
    ctx.fillStyle   = ballGrad;
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, r, 0, Math.PI * 2);
    ctx.fill();

    // 小球高光
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.arc(bp.x - r*0.28, bp.y - r*0.28, r * 0.3, 0, Math.PI * 2);
    ctx.fill();

    // 高连击时增加环绕音符火花，强化“越连越燃”的视觉成长。
    if (state.combo >= 10 || isDash) {
      var sparkCount = state.combo >= 30 || isDash ? 7 : 4;
      for (var oi = 0; oi < sparkCount; oi++) {
        var orbitAngle = -state.elapsed * 0.004 + oi * Math.PI * 2 / sparkCount;
        var sparkOrbit = r + 8 + (oi % 2) * 5;
        ctx.globalAlpha = 0.45 + (oi % 3) * 0.16;
        ctx.fillStyle = isDash ? '#ffd86a' : lv.colors.track;
        ctx.beginPath();
        ctx.arc(bp.x + Math.cos(orbitAngle) * sparkOrbit,
                bp.y + Math.sin(orbitAngle) * sparkOrbit * 0.62,
                1.5 + (oi % 2), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  // ============================================================
  // 粒子绘制
  // ============================================================
  function drawParticles() {
    state.particles.forEach(function(p) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.shadowColor = p.color;
      ctx.shadowBlur  = 6;
      ctx.fillStyle   = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  // ============================================================
  // 浮动文字绘制
  // ============================================================
  function drawFloatTexts() {
    state.floatTexts.forEach(function(ft) {
      ctx.save();
      ctx.globalAlpha = ft.alpha;
      ctx.fillStyle = ft.color;
      ctx.shadowColor = ft.color;
      ctx.shadowBlur = 8;
      ctx.font = 'bold 18px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    });
  }

  // ============================================================
  // 工具函数
  // ============================================================
  function hexToRgba(hex, alpha) {
    // 支持 #rrggbb 和已有 rgba 字符串
    if (!hex || hex.indexOf('rgba') === 0) return hex || 'rgba(0,0,0,0)';
    if (hex.indexOf('#') === 0) {
      var r = parseInt(hex.slice(1,3), 16);
      var g = parseInt(hex.slice(3,5), 16);
      var b = parseInt(hex.slice(5,7), 16);
      return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
    }
    return hex;
  }

  // ============================================================
  // 公开接口
  // ============================================================
  return {
    initCanvas:    initCanvas,
    startLevel:    startLevel,
    stopGame:      stopGame,
    pauseGame:     pauseGame,
    resumeGame:    resumeGame,
    setMouseTarget: setMouseTarget,
    setMouseSensitivity: setMouseSensitivity,
    getMouseSensitivity: function() { return mouseSensitivity; },
    activateSkill:  activateSkill,
    getState:      function() { return state; },
    isRunning:     function() { return gameRunning; },
    isPaused:      function() { return gamePaused; },
    getGradeThresholds: function() {
      return { sPlus:GRADE_THRESHOLDS.sPlus, s:GRADE_THRESHOLDS.s, a:GRADE_THRESHOLDS.a, b:GRADE_THRESHOLDS.b };
    },
    getGradeForCompletion: calcGradeFromPercent,
    isPassingGrade: isPassingGrade
  };
})();
