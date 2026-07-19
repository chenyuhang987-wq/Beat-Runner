/* ============================================================
   Beat Runner - 关卡配置系统 (levels.js)
   定义三个关卡的配置、障碍模式和道具规则
   ============================================================ */

var BeatLevels = (function() {
  'use strict';

  // ---------- 关卡配置 ----------
  var LEVELS = [
    {
      id: 1,
      name: '脉冲都市',
      subtitle: '第一关',
      difficulty: '简单',
      // 根据本地 Immortals 音频的主拍估算为 108 BPM，障碍在每个整拍网格生成。
      bpm: 108,
      duration: 55,          // 秒
      musicTitle: 'IMMORTALS',
      songHook: 'Sync to the beat',
      musicAsset: 'assets/music/immortals.mp3',
      motionSpeedMultiplier: 0.82,
      mechanic: '音盾教学 · 固定音墙',
      // 配色
      colors: {
        bg1: '#020215',
        bg2: '#05052a',
        track: '#00d4ff',
        trackGlow: 'rgba(0,212,255,0.4)',
        obstacle: '#ff2d78',
        noteColor: '#39ff14',
        rareNoteColor: '#ffd700',
        particle: '#00d4ff',
        ballColor: '#00d4ff',
        skillHint: 'A',  // 本关教学技能
      },
      // 障碍生成规则（每4拍为单位）
      obstacleRules: [
        // phase: 0-14 进行, 14+ 高潮
        { phase: 0,  pattern: 'single',     freq: 0.4 },
        { phase: 4,  pattern: 'dual',       freq: 0.5 },
        { phase: 8,  pattern: 'single',     freq: 0.6 },
        { phase: 12, pattern: 'triple',     freq: 0.5 },
      ],
      // 道具生成频率
      noteFreq: 0.7,
      rareNoteFreq: 0.15,
      energyFreq: 0.2,
    },
    {
      id: 2,
      name: '霓虹风暴',
      subtitle: '第二关',
      difficulty: '中等',
      // Lose Control 的主拍约为 81 BPM，障碍密度随节拍而不是按帧随机出现。
      bpm: 81,
      duration: 55,
      musicTitle: 'LOSE CONTROL',
      songHook: 'Ride the rhythm',
      musicAsset: 'assets/music/lose-control.mp3',
      motionSpeedMultiplier: 0.98,
      mechanic: '移动音墙 · 慢拍与冲刺',
      colors: {
        bg1: '#100020',
        bg2: '#200010',
        track: '#ff2d78',
        trackGlow: 'rgba(255,45,120,0.4)',
        obstacle: '#ff8c00',
        noteColor: '#b455ff',
        rareNoteColor: '#ffd700',
        particle: '#ff2d78',
        ballColor: '#ff2d78',
        skillHint: 'S',
      },
      obstacleRules: [
        { phase: 0,  pattern: 'dual',       freq: 0.55 },
        { phase: 4,  pattern: 'moving',     freq: 0.5  },
        { phase: 8,  pattern: 'triple',     freq: 0.6  },
        { phase: 12, pattern: 'moving_dual',freq: 0.65 },
      ],
      noteFreq: 0.65,
      rareNoteFreq: 0.2,
      energyFreq: 0.25,
    },
    {
      id: 3,
      name: '星际终章',
      subtitle: '第三关',
      difficulty: '较高',
      // Way Back 音频的主拍约为 108 BPM；第三关仍最快，但已随整体难度下调速度。
      bpm: 108,
      duration: 55,
      musicTitle: 'WAY BACK',
      songHook: 'Keep control',
      musicAsset: 'assets/music/way-back.mp3',
      motionSpeedMultiplier: 1.16,
      mechanic: '赛道缺口 · 音爆连锁',
      colors: {
        bg1: '#0a0510',
        bg2: '#150a00',
        track: '#ffd700',
        trackGlow: 'rgba(255,215,0,0.4)',
        obstacle: '#ffffff',
        noteColor: '#ffd700',
        rareNoteColor: '#ffffff',
        particle: '#ffd700',
        ballColor: '#ffd700',
        skillHint: 'F',
      },
      obstacleRules: [
        { phase: 0,  pattern: 'triple',     freq: 0.65 },
        { phase: 4,  pattern: 'moving_dual',freq: 0.7  },
        { phase: 8,  pattern: 'quad',       freq: 0.7  },
        { phase: 12, pattern: 'surge',      freq: 0.8  },
      ],
      noteFreq: 0.6,
      rareNoteFreq: 0.25,
      energyFreq: 0.3,
    }
  ];

  // ---------- 障碍模式定义 ----------
  // 赛道分为 5 列（0~4），每列宽度均等
  // 障碍组必须保留至少 2 列可通过
  var PATTERNS = {
    // 单个障碍
    single: function(beat) {
      var col = (beat % 5);
      return [{ col: col, width: 1 }];
    },
    // 双障碍（确保有空隙）
    dual: function(beat) {
      var cols = [[0,2],[1,3],[2,4],[0,3],[1,4]];
      var pair = cols[beat % cols.length];
      return [
        { col: pair[0], width: 1 },
        { col: pair[1], width: 1 }
      ];
    },
    // 三障碍（确保连续2格可通）
    triple: function(beat) {
      var patterns = [
        [{col:0,w:1},{col:2,w:1},{col:4,w:1}],
        [{col:0,w:1},{col:1,w:1},{col:3,w:1}],
        [{col:2,w:1},{col:3,w:1},{col:4,w:-1}]  // -1代表只取2个
      ];
      var p = patterns[beat % 3];
      return p.filter(function(o){ return o.w !== -1; }).map(function(o){
        return { col: o.col, width: 1 };
      });
    },
    // 四列障碍（只有一格空）
    quad: function(beat) {
      var safe = beat % 5;
      var obs = [];
      for (var i = 0; i < 5; i++) {
        if (i !== safe) obs.push({ col: i, width: 1 });
      }
      return obs;
    },
    // 移动障碍
    moving: function(beat) {
      var col = beat % 5;
      return [{ col: col, width: 1, moving: true, moveDir: (beat%2===0) ? 1 : -1 }];
    },
    // 双移动障碍
    moving_dual: function(beat) {
      var base = beat % 3;
      return [
        { col: base,     width: 1, moving: true, moveDir: 1  },
        { col: base + 2, width: 1, moving: true, moveDir: -1 }
      ];
    },
    // 波涌模式（密集）
    surge: function(beat) {
      var patterns = [
        [{col:0,width:2}],
        [{col:3,width:2}],
        [{col:1,width:1},{col:3,width:1}],
        [{col:0,width:1},{col:2,width:1},{col:4,width:1}]
      ];
      return patterns[beat % patterns.length];
    }
  };

  // ---------- 公开接口 ----------
  function getLevel(id) {
    return LEVELS.find(function(l){ return l.id === id; }) || LEVELS[0];
  }

  function getAllLevels() {
    return LEVELS;
  }

  // 根据当前关卡配置、当前拍数、随机种子生成障碍配置
  function generateObstacles(levelId, beatNum, rng, musicSection) {
    var level = getLevel(levelId);
    var phase = Math.floor(beatNum / 4);

    // 找当前 phase 对应规则
    var rule = level.obstacleRules[0];
    for (var i = level.obstacleRules.length - 1; i >= 0; i--) {
      if (phase >= level.obstacleRules[i].phase) {
        rule = level.obstacleRules[i];
        break;
      }
    }

    // 歌曲段落同时控制障碍密度：主歌清晰、Build递进、副歌与Drop更有冲击力
    var sectionScale = {
      INTRO: 0.62,
      VERSE: 0.86,
      BUILD: 1.0,
      CHORUS: 1.14,
      DROP: 1.24,
      FINAL: 1.3
    }[musicSection] || 1;
    var spawnChance = Math.min(0.94, rule.freq * sectionScale);
    if ((rng || Math.random)() > spawnChance) return [];

    var patternFn = PATTERNS[rule.pattern] || PATTERNS.single;
    // 每个副歌小节的强拍升级一次障碍组合，但始终保留可通过路线
    if ((musicSection === 'CHORUS' || musicSection === 'DROP' || musicSection === 'FINAL') && beatNum % 4 === 0) {
      patternFn = levelId === 1 ? PATTERNS.dual : (levelId === 2 ? PATTERNS.triple : PATTERNS.quad);
    }
    return patternFn(beatNum);
  }

  // 保存/读取关卡解锁和最高分。只有 A / S / S+ 才算达标并解锁下一关。
  function saveProgress(levelId, score, grade, completionPercent) {
    try {
      var data = loadProgress();
      var qualified = grade === 'A' || grade === 'S' || grade === 'S+';
      var percent = Math.max(0, Math.min(100, Math.round(Number(completionPercent) || 0)));

      if (!data.bestScores[levelId] || score > data.bestScores[levelId]) {
        data.bestScores[levelId] = Math.floor(score);
      }
      if (!data.bestCompletion[levelId] || percent > data.bestCompletion[levelId]) {
        data.bestCompletion[levelId] = percent;
        data.bestGrades[levelId] = grade || 'C';
      }

      if (qualified) {
        if (!data.unlocked.includes(levelId)) data.unlocked.push(levelId);
        data.completed[levelId] = true;
        if (levelId < 3 && !data.unlocked.includes(levelId + 1)) {
          data.unlocked.push(levelId + 1);
        }
      }

      data.unlocked.sort(function(a, b) { return a - b; });
      localStorage.setItem('beatrunner_progress', JSON.stringify(data));
      return data;
    } catch(e) {
      console.warn('关卡进度保存失败:', e);
      return null;
    }
  }

  function loadProgress() {
    var defaults = { version: 3, unlocked: [1], completed: {}, bestScores: {}, bestGrades: {}, bestCompletion: {} };
    try {
      var raw = localStorage.getItem('beatrunner_progress');
      if (raw) {
        var parsed = JSON.parse(raw);

        // v2.20 及更早版本会“只要完成就解锁”，无法判断是否达到 A。
        // 首次打开 v2.21 时保留最高分，但重置错误解锁状态，之后严格按 A 评级解锁。
        if (parsed.version !== 3) {
          var migrated = {
            version: 3,
            unlocked: [1],
            completed: {},
            bestScores: parsed.bestScores && typeof parsed.bestScores === 'object' ? parsed.bestScores : {},
            bestGrades: {},
            bestCompletion: {}
          };
          localStorage.setItem('beatrunner_progress', JSON.stringify(migrated));
          return migrated;
        }

        if (!Array.isArray(parsed.unlocked)) parsed.unlocked = [1];
        if (parsed.unlocked.indexOf(1) === -1) parsed.unlocked.push(1);
        if (!parsed.bestScores || typeof parsed.bestScores !== 'object') parsed.bestScores = {};
        if (!parsed.completed || typeof parsed.completed !== 'object') parsed.completed = {};
        if (!parsed.bestGrades || typeof parsed.bestGrades !== 'object') parsed.bestGrades = {};
        if (!parsed.bestCompletion || typeof parsed.bestCompletion !== 'object') parsed.bestCompletion = {};
        parsed.version = 3;
        return parsed;
      }
    } catch(e) {}
    return defaults;
  }

  function isUnlocked(levelId) {
    return loadProgress().unlocked.includes(levelId);
  }

  function getBestScore(levelId) {
    return loadProgress().bestScores[levelId] || 0;
  }

  return {
    getLevel: getLevel,
    getAllLevels: getAllLevels,
    generateObstacles: generateObstacles,
    saveProgress: saveProgress,
    loadProgress: loadProgress,
    isUnlocked: isUnlocked,
    getBestScore: getBestScore
  };
})();
