/* ============================================================
   Beat Runner - 音频系统 (audio.js)
   使用 Web Audio API 生成程序化音乐和音效
   ============================================================ */

var BeatAudio = (function() {
  'use strict';

  // ---------- 状态 ----------
  var ctx = null;           // AudioContext
  var masterGain = null;    // 主音量
  var musicGain = null;     // 音乐音量
  var sfxGain = null;       // 音效音量
  var muted = false;

  // 当前音乐节点
  var currentMusicNodes = [];
  var musicAudio = null;       // 用户提供的本地 MP3 播放器
  var mediaSourceNode = null;  // 兼容旧浏览器时保留的音频节点引用
  var musicScheduler = null;    // setInterval 调度器
  var beatCallback = null;      // 节拍回调
  var transportPaused = false;  // 暂停时冻结音乐与节拍回调
  var musicTransport = null;    // 由 AudioContext 时钟驱动的歌曲传输状态
  var performanceBoost = 0;     // Combo 带来的额外音乐层强度

  // 音量设置（从 localStorage 读取）
  var settings = {
    master: 0.8,
    music:  0.7,
    sfx:    0.9
  };

  // 各关卡音乐配置
  var levelMusicConfigs = {
    1: {
      bpm: 108,
      key: 'C',
      scale: 'minor_pentatonic',
      style: 'english_pop',
      title: 'IMMORTALS',
      hook: 'Sync to the beat',
      audioSrc: 'assets/music/immortals.mp3',
      useVoiceCue: false,
      speechRate: 1.08,
      chordRoots: [0, 3, 1, 4],
      sections: [
        { startBar:0,  name:'INTRO',  intensity:0.48 },
        { startBar:3,  name:'VERSE',  intensity:0.68 },
        { startBar:7,  name:'BUILD',  intensity:0.82 },
        { startBar:11, name:'CHORUS', intensity:1.05 },
        { startBar:17, name:'FINAL',  intensity:1.18 }
      ],
      lyrics: [
        { bar:0,  text:'Sync to the beat' },
        { bar:3,  text:'Follow the pulse' },
        { bar:7,  text:'Hold your line' },
        { bar:11, text:'Feel the drop' },
        { bar:13, text:'Stay in control' },
        { bar:17, text:'Sync to the beat' },
        { bar:20, text:'Keep the rhythm alive' }
      ],
      baseFreqs: [130.81, 155.56, 174.61, 196.00, 233.08], // C3 pentatonic
    },
    2: {
      bpm: 81,
      key: 'G',
      scale: 'dorian',
      style: 'english_pop',
      title: 'LOSE CONTROL',
      hook: 'Ride the rhythm',
      audioSrc: 'assets/music/lose-control.mp3',
      useVoiceCue: false,
      speechRate: 1.2,
      chordRoots: [0, 2, 4, 1],
      sections: [
        { startBar:0,  name:'INTRO',  intensity:0.58 },
        { startBar:4,  name:'VERSE',  intensity:0.78 },
        { startBar:9,  name:'BUILD',  intensity:0.94 },
        { startBar:13, name:'CHORUS', intensity:1.15 },
        { startBar:21, name:'DROP',   intensity:1.28 },
        { startBar:26, name:'FINAL',  intensity:1.36 }
      ],
      lyrics: [
        { bar:0,  text:'Ride the rhythm' },
        { bar:4,  text:'Follow the pulse' },
        { bar:9,  text:'The storm is rising' },
        { bar:13, text:'Hold your line' },
        { bar:17, text:'Nothing can slow us down' },
        { bar:21, text:'Ride the rhythm' },
        { bar:26, text:'Keep control' }
      ],
      baseFreqs: [98.00, 116.54, 130.81, 146.83, 174.61], // G2 dorian
    },
    3: {
      bpm: 108,
      key: 'A',
      scale: 'phrygian',
      style: 'english_pop',
      title: 'WAY BACK',
      hook: 'Keep control',
      audioSrc: 'assets/music/way-back.mp3',
      useVoiceCue: false,
      speechRate: 1.32,
      chordRoots: [0, 4, 2, 3],
      sections: [
        { startBar:0,  name:'INTRO',  intensity:0.68 },
        { startBar:4,  name:'VERSE',  intensity:0.88 },
        { startBar:10, name:'BUILD',  intensity:1.05 },
        { startBar:15, name:'CHORUS', intensity:1.25 },
        { startBar:23, name:'DROP',   intensity:1.42 },
        { startBar:29, name:'FINAL',  intensity:1.52 }
      ],
      lyrics: [
        { bar:0,  text:'Keep control' },
        { bar:4,  text:'Follow the falling light' },
        { bar:10, text:'Cross the line' },
        { bar:15, text:'Stay with the beat' },
        { bar:19, text:'We can reach this far' },
        { bar:23, text:'Keep, keep control' },
        { bar:29, text:'Hold the rhythm' },
        { bar:33, text:'Come alive' }
      ],
      baseFreqs: [110.00, 123.47, 146.83, 164.81, 196.00], // A2 phrygian
    }
  };

  // ---------- 初始化 ----------
  function init() {
    // 防止多次点击开始时重复创建 AudioContext 和增益节点
    if (ctx) return true;
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) { console.warn('Web Audio API 不支持'); return false; }
      ctx = new AudioCtx();

      masterGain = ctx.createGain();
      masterGain.gain.value = settings.master;

      musicGain = ctx.createGain();
      musicGain.gain.value = settings.music;
      musicGain.connect(masterGain);

      sfxGain = ctx.createGain();
      sfxGain.gain.value = settings.sfx;
      sfxGain.connect(masterGain);

      masterGain.connect(ctx.destination);

      // 加载存储的设置
      loadSettings();
      return true;
    } catch(e) {
      console.error('音频初始化失败:', e);
      return false;
    }
  }

  // 确保 AudioContext 处于运行状态（用户手势后调用）
  function resume() {
    if (!ctx) init();
    transportPaused = false;
    var resumeAudio = function() {
      if (musicAudio && musicTransport && musicTransport.mode === 'external' && musicAudio.paused) {
        var playPromise = musicAudio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(function(error) {
            console.warn('本地音乐恢复失败:', error);
          });
        }
      }
    };
    if (ctx && ctx.state === 'suspended') {
      var result = ctx.resume();
      if (result && typeof result.then === 'function') result.then(resumeAudio);
      if (window.speechSynthesis && window.speechSynthesis.paused) {
        try { window.speechSynthesis.resume(); } catch(e) {}
      }
      return result;
    }
    resumeAudio();
    return Promise.resolve();
  }

  function pause() {
    transportPaused = true;
    if (musicAudio && !musicAudio.paused) musicAudio.pause();
    if (window.speechSynthesis) {
      try { window.speechSynthesis.pause(); } catch(e) {}
    }
    if (ctx && ctx.state === 'running') {
      return ctx.suspend();
    }
    return Promise.resolve();
  }

  // ---------- 工具函数 ----------

  // 创建振荡器
  function createOsc(type, freq, detune) {
    var osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.value = freq || 440;
    if (detune) osc.detune.value = detune;
    return osc;
  }

  // 创建增益节点
  function createGainNode(value) {
    var g = ctx.createGain();
    g.gain.value = value || 1;
    return g;
  }

  // ADSR 包络
  function applyADSR(gainNode, now, attack, decay, sustain, release, totalTime) {
    var g = gainNode.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(0, now);
    g.linearRampToValueAtTime(1, now + attack);
    g.linearRampToValueAtTime(sustain, now + attack + decay);
    g.setValueAtTime(sustain, now + totalTime - release);
    g.linearRampToValueAtTime(0, now + totalTime);
  }

  // 低通滤波器
  function createFilter(type, freq, q) {
    var filter = ctx.createBiquadFilter();
    filter.type = type || 'lowpass';
    filter.frequency.value = freq || 1000;
    filter.Q.value = q || 1;
    return filter;
  }

  // ---------- 停止当前音乐 ----------
  function stopMusic() {
    transportPaused = false;
    if (musicScheduler) {
      clearInterval(musicScheduler);
      musicScheduler = null;
    }
    // 停止所有音乐节点
    currentMusicNodes.forEach(function(node) {
      try { node.stop(); } catch(e) {}
      try { node.disconnect(); } catch(e) {}
    });
    currentMusicNodes = [];
    if (mediaSourceNode) {
      try { mediaSourceNode.disconnect(); } catch(e) {}
      mediaSourceNode = null;
    }
    if (musicAudio) {
      try { musicAudio.pause(); } catch(e) {}
      try { musicAudio.currentTime = 0; } catch(e) {}
      try { musicAudio.removeAttribute('src'); musicAudio.load(); } catch(e) {}
      musicAudio = null;
    }
    musicTransport = null;
    performanceBoost = 0;
    if (window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch(e) {}
    }
  }

  // ---------- 关卡音乐播放 ----------
  function playLevelMusic(level, onBeat) {
    if (!ctx && !init()) return;
    stopMusic();
    resume();
    beatCallback = onBeat || null;

    var config = levelMusicConfigs[level] || levelMusicConfigs[1];
    // 浏览器支持 HTMLAudioElement 时播放用户提供的本地 MP3；
    // 不支持时回退到程序化音乐，确保离线演示仍可运行。
    if (config.audioSrc && typeof window.Audio === 'function' && ctx && musicGain) {
      startExternalTrack(config, level);
    } else {
      startEnglishPopSong(config, level);
    }
  }

  // ---------- 本地 MP3：Audio 元素播放 + AudioContext 节拍时钟 ----------
  function startExternalTrack(config, level) {
    var audio;
    try {
      // 优先使用 HTML 中的隐藏 audio 元素，file:// 双击运行时兼容性更好。
      audio = document.getElementById('bg-music') || new window.Audio();
      audio.preload = 'auto';
      audio.loop = false;
      audio.volume = 0;
      audio.src = config.audioSrc;
      musicAudio = audio;
      syncExternalMusicVolume();

      var beatSec = 60 / config.bpm;
      musicTransport = {
        level: level,
        config: config,
        beatSec: beatSec,
        startTime: 0,
        audioStartOffset: config.audioStartOffset || 0,
        nextCallbackBeat: 0,
        running: true,
        mode: 'external'
      };

      function schedulerTick() {
        if (!ctx || !musicTransport || transportPaused || !musicAudio) return;
        var transport = musicTransport;
        var audioPosition = Math.max(0, musicAudio.currentTime - transport.audioStartOffset);
        var beatFloat = audioPosition / beatSec;
        while (transport.nextCallbackBeat <= Math.floor(beatFloat)) {
          var callbackBeat = transport.nextCallbackBeat;
          var meta = getBeatMeta(config, callbackBeat);
          if (beatCallback) beatCallback(callbackBeat + 1, callbackBeat % 4 === 0, meta);
          transport.nextCallbackBeat++;
        }
      }

      schedulerTick();
      musicScheduler = setInterval(schedulerTick, 25);
      var playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(function(error) {
          // 本地文件路径或浏览器策略异常时退回程序化音乐，不让关卡卡死。
          console.warn('本地 MP3 播放失败，切换程序化音乐:', error);
          if (musicTransport && musicTransport.mode === 'external') {
            stopMusic();
            startEnglishPopSong(config, level);
          }
        });
      }
    } catch(error) {
      console.warn('本地 MP3 初始化失败，切换程序化音乐:', error);
      if (audio && musicAudio === audio) stopMusic();
      startEnglishPopSong(config, level);
    }
  }

  // HTMLAudioElement 不经过 musicGain，因此单独同步主音量、音乐音量和静音状态。
  function syncExternalMusicVolume() {
    if (!musicAudio) return;
    musicAudio.volume = muted ? 0 : Math.max(0, Math.min(1, settings.master * settings.music));
  }

  // ---------- 原创英文电子歌曲：统一音频时钟调度 ----------
  function startEnglishPopSong(config, level) {
    var beatSec = 60 / config.bpm;
    musicTransport = {
      level: level,
      config: config,
      beatSec: beatSec,
      startTime: ctx.currentTime + 0.12,
      nextScheduledBeat: 0,
      nextCallbackBeat: 0,
      running: true
    };

    function schedulerTick() {
      if (!ctx || !musicTransport || transportPaused) return;
      var transport = musicTransport;
      var scheduleUntil = ctx.currentTime + 0.28;

      // 前瞻调度音符，避免 setInterval 抖动造成鼓点漂移
      while (transport.startTime + transport.nextScheduledBeat * beatSec < scheduleUntil) {
        var beatIndex = transport.nextScheduledBeat;
        var beatTime = transport.startTime + beatIndex * beatSec;
        scheduleEnglishPopBeat(config, beatIndex, beatTime, beatSec);
        transport.nextScheduledBeat++;
      }

      // 到达真实音频时间后再通知游戏和歌词 UI
      var beatFloat = (ctx.currentTime - transport.startTime) / beatSec;
      while (transport.nextCallbackBeat <= Math.floor(beatFloat)) {
        var callbackBeat = transport.nextCallbackBeat;
        var meta = getBeatMeta(config, callbackBeat);
        if (config.useVoiceCue !== false && meta.lyricStart && (meta.section === 'CHORUS' || meta.section === 'DROP' || meta.section === 'FINAL')) {
          speakEnglishHook(meta.lyric, config);
        }
        if (beatCallback) beatCallback(callbackBeat + 1, callbackBeat % 4 === 0, meta);
        transport.nextCallbackBeat++;
      }
    }

    schedulerTick();
    musicScheduler = setInterval(schedulerTick, 25);
  }

  function getSectionForBar(config, bar) {
    var current = config.sections[0];
    for (var i = 0; i < config.sections.length; i++) {
      if (bar >= config.sections[i].startBar) current = config.sections[i];
      else break;
    }
    return current;
  }

  function getLyricForBar(config, bar) {
    var current = config.lyrics[0];
    var isStart = false;
    for (var i = 0; i < config.lyrics.length; i++) {
      if (bar >= config.lyrics[i].bar) {
        current = config.lyrics[i];
        isStart = bar === config.lyrics[i].bar;
      } else break;
    }
    return { text: current ? current.text : config.hook, isStart: isStart };
  }

  function getBeatMeta(config, beatIndex) {
    var bar = Math.floor(beatIndex / 4);
    var section = getSectionForBar(config, bar);
    var lyric = getLyricForBar(config, bar);
    return {
      songTitle: config.title,
      hook: config.hook,
      section: section.name,
      intensity: section.intensity,
      lyric: lyric.text,
      lyricStart: lyric.isStart && beatIndex % 4 === 0,
      bar: bar,
      beatInBar: beatIndex % 4
    };
  }

  function scheduleEnglishPopBeat(config, beatIndex, time, beatSec) {
    var meta = getBeatMeta(config, beatIndex);
    var beatInBar = meta.beatInBar;
    var bar = meta.bar;
    var intensity = meta.intensity + performanceBoost;
    var freqs = config.baseFreqs;
    var rootIndex = config.chordRoots[bar % config.chordRoots.length] % freqs.length;

    // 英文流行电子的稳定四拍：段落越强，鼓组和切分越丰富
    if (intensity >= 0.62 || beatInBar % 2 === 0) currentMusicNodes.push(makeKick(time));
    if (beatInBar === 1 || beatInBar === 3) currentMusicNodes.push(makeSnare(time));
    currentMusicNodes.push(makeHiHat(time, 0.08 + intensity * 0.06));
    currentMusicNodes.push(makeHiHat(time + beatSec * 0.5, 0.07 + intensity * 0.05));
    if (intensity >= 1.15) {
      currentMusicNodes.push(makeHiHat(time + beatSec * 0.25, 0.07));
      currentMusicNodes.push(makeHiHat(time + beatSec * 0.75, 0.06));
    }

    // 每拍低音跟随和弦根音；副歌加入切分回答
    currentMusicNodes.push(makeSynthBass(time, freqs[rootIndex] * 0.5, beatSec * 0.72));
    if (intensity >= 1 && beatInBar === 2) {
      currentMusicNodes.push(makeSynthBass(time + beatSec * 0.5, freqs[(rootIndex + 2) % freqs.length] * 0.5, beatSec * 0.36));
    }

    // 每小节第一拍铺和弦，Build/Chorus 逐步抬升音域
    if (beatInBar === 0) {
      [0, 2, 4].forEach(function(offset) {
        var noteIndex = (rootIndex + offset) % freqs.length;
        currentMusicNodes.push(makePad(time, freqs[noteIndex] * 2, beatSec * 3.55));
      });
    }

    // Verse 使用短促旋律；Chorus/Drop 使用类似 Vocal Chop 的元音合成层
    var melodyIndex = (rootIndex + [2, 4, 3, 1][beatInBar]) % freqs.length;
    if (meta.section === 'VERSE' || meta.section === 'BUILD') {
      currentMusicNodes.push(makeSynthLead(time + beatSec * 0.08, freqs[melodyIndex] * 4, beatSec * 0.42));
    }
    if (meta.section === 'CHORUS' || meta.section === 'DROP' || meta.section === 'FINAL') {
      var vowel = ['ah', 'oh', 'ee', 'ah'][beatInBar];
      currentMusicNodes.push(makeVocalChop(time + beatSec * 0.04, freqs[melodyIndex] * 2, beatSec * 0.58, vowel));
    }
  }

  function makeVocalChop(time, freq, dur, vowel) {
    var formants = {
      ah: [800, 1150],
      oh: [500, 900],
      ee: [350, 2200]
    };
    var pair = formants[vowel] || formants.ah;
    var source = createOsc('sawtooth', freq);
    var source2 = createOsc('triangle', freq * 2.001);
    var f1 = createFilter('bandpass', pair[0], 8);
    var f2 = createFilter('bandpass', pair[1], 10);
    var g = createGainNode(0);
    applyADSR(g, time, 0.025, 0.08, 0.52, 0.12, dur);
    source.connect(f1); source.connect(f2); source2.connect(f2);
    f1.connect(g); f2.connect(g); g.connect(musicGain);
    source.start(time); source2.start(time);
    source.stop(time + dur + 0.15); source2.stop(time + dur + 0.15);
    return source;
  }

  // 浏览器存在本地语音时，用低音量短句增强英文 Hook；无语音时保留 Vocal Chop 与字幕
  function speakEnglishHook(text, config) {
    if (muted || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    try {
      window.speechSynthesis.cancel();
      var utter = new window.SpeechSynthesisUtterance(text);
      utter.lang = 'en-US';
      utter.rate = config.speechRate || 1.15;
      utter.pitch = config.bpm >= 140 ? 1.12 : 1.02;
      utter.volume = Math.min(0.52, settings.master * settings.music * 0.7);
      window.speechSynthesis.speak(utter);
    } catch(e) {}
  }

  function setPerformanceIntensity(combo) {
    performanceBoost = Math.min(0.28, Math.floor(Math.max(0, combo || 0) / 5) * 0.04);
  }

  function duckMusic() {
    if (!ctx || !musicGain) return;
    var now = ctx.currentTime;
    var normal = settings.music;
    musicGain.gain.cancelScheduledValues(now);
    musicGain.gain.setValueAtTime(normal, now);
    musicGain.gain.linearRampToValueAtTime(normal * 0.3, now + 0.04);
    musicGain.gain.linearRampToValueAtTime(normal, now + 0.48);
  }

  // ---------- 程序化回退：第一关节拍层 (BPM 108) ----------
  function startAmbientMusic(config, beatInterval) {
    var bps = config.bpm / 60;  // beats per second
    var beatSec = 1 / bps;      // seconds per beat

    var loopLength = 8; // 8 拍为一个循环
    var loopDur = loopLength * beatSec;

    // 音阶频率 (C小调五声音阶)
    var freqs = config.baseFreqs;

    function scheduleLoop(startTime) {
      // ---- 底鼓 ----
      [0, 2, 4, 6].forEach(function(beat) {
        var t = startTime + beat * beatSec;
        var kick = makeKick(t);
        currentMusicNodes.push(kick);
      });

      // ---- 军鼓（2、6拍）----
      [1, 5].forEach(function(beat) {
        var t = startTime + beat * beatSec;
        var snare = makeSnare(t);
        currentMusicNodes.push(snare);
      });

      // ---- hi-hat (每拍半拍) ----
      for (var i = 0; i < 16; i++) {
        var t = startTime + i * beatSec * 0.5;
        var hat = makeHiHat(t, 0.15);
        currentMusicNodes.push(hat);
      }

      // ---- 低音线 ----
      var bassPattern = [0, 0, 2, 0, 3, 3, 1, 0];
      bassPattern.forEach(function(noteIdx, beat) {
        var t = startTime + beat * beatSec;
        var freq = freqs[noteIdx] * 0.5;
        var bass = makeBass(t, freq, beatSec * 0.8);
        currentMusicNodes.push(bass);
      });

      // ---- 旋律线 ----
      var melodyPattern = [
        {n:2, b:0, d:0.5}, {n:4, b:1, d:0.5}, {n:3, b:2, d:1},
        {n:1, b:4, d:0.5}, {n:2, b:5, d:0.5}, {n:0, b:6, d:1.5}
      ];
      melodyPattern.forEach(function(note) {
        var t = startTime + note.b * beatSec;
        var freq = freqs[note.n] * 2;
        var pad = makePad(t, freq, note.d * beatSec * 0.9);
        currentMusicNodes.push(pad);
      });

      // ---- 氛围层 ----
      var atmoFreq = freqs[0] * 4;
      var atmo = makeAtmosphere(startTime, atmoFreq, loopDur);
      currentMusicNodes.push(atmo);
    }

    // 初始调度 + 循环
    var startT = ctx.currentTime + 0.1;
    scheduleLoop(startT);

    var loopTimer = setInterval(function() {
      if (!ctx) { clearInterval(loopTimer); return; }
      if (transportPaused) return;
      startT += loopDur;
      scheduleLoop(startT);
    }, loopDur * 1000 - 100);

    currentMusicNodes.push({ stop: function() { clearInterval(loopTimer); } });
  }

  // ---------- 程序化回退：第二关节拍层 (BPM 81) ----------
  function startSynthDanceMusic(config, beatInterval) {
    var bps = config.bpm / 60;
    var beatSec = 1 / bps;
    var loopLength = 8;
    var loopDur = loopLength * beatSec;
    var freqs = config.baseFreqs;

    function scheduleLoop(startTime) {
      // ---- 底鼓（4 on floor）----
      [0, 1, 2, 3, 4, 5, 6, 7].forEach(function(beat) {
        var t = startTime + beat * beatSec;
        var kick = makeKick(t);
        currentMusicNodes.push(kick);
      });

      // ---- 军鼓（拍2、4、6、8的后半拍）----
      [0.5, 2.5, 4.5, 6.5].forEach(function(beat) {
        var t = startTime + beat * beatSec;
        var snare = makeSnare(t);
        currentMusicNodes.push(snare);
      });

      // ---- 16分音符 hi-hat ----
      for (var i = 0; i < 32; i++) {
        var t = startTime + i * beatSec * 0.25;
        var vel = (i % 4 === 0) ? 0.3 : 0.1;
        var hat = makeHiHat(t, vel);
        currentMusicNodes.push(hat);
      }

      // ---- 低音线（切分节奏）----
      var bassPattern = [
        {n:0, b:0, d:0.75}, {n:0, b:1, d:0.25}, {n:2, b:1.5, d:0.5},
        {n:3, b:2, d:0.75}, {n:1, b:3, d:0.25}, {n:0, b:3.5, d:0.5},
        {n:2, b:4, d:0.75}, {n:4, b:5, d:0.25}, {n:3, b:5.5, d:0.5},
        {n:1, b:6, d:0.75}, {n:0, b:7, d:0.25}
      ];
      bassPattern.forEach(function(note) {
        var t = startTime + note.b * beatSec;
        var freq = freqs[note.n];
        var bass = makeSynthBass(t, freq, note.d * beatSec * 0.9);
        currentMusicNodes.push(bass);
      });

      // ---- 合成器铅声 ----
      var leadPattern = [
        {n:4, b:0, d:0.5}, {n:3, b:1, d:0.5}, {n:2, b:2, d:1},
        {n:4, b:3.5, d:0.5}, {n:3, b:4, d:0.5}, {n:1, b:5, d:0.5},
        {n:0, b:6, d:0.75}, {n:2, b:7, d:0.25}
      ];
      leadPattern.forEach(function(note) {
        var t = startTime + note.b * beatSec;
        var freq = freqs[note.n] * 4;
        var lead = makeSynthLead(t, freq, note.d * beatSec * 0.85);
        currentMusicNodes.push(lead);
      });

      // ---- 和弦垫 ----
      [[0,2,4], [0,1,3]].forEach(function(chord, ci) {
        var t = startTime + ci * 4 * beatSec;
        chord.forEach(function(noteIdx) {
          var freq = freqs[noteIdx] * 2;
          var pad = makePad(t, freq, 4 * beatSec * 0.9);
          currentMusicNodes.push(pad);
        });
      });
    }

    var startT = ctx.currentTime + 0.1;
    scheduleLoop(startT);

    var loopTimer = setInterval(function() {
      if (!ctx) { clearInterval(loopTimer); return; }
      if (transportPaused) return;
      startT += loopDur;
      scheduleLoop(startT);
    }, loopDur * 1000 - 100);

    currentMusicNodes.push({ stop: function() { clearInterval(loopTimer); } });
  }

  // ---------- 程序化回退：第三关节拍层 (BPM 108) ----------
  function startEpicMusic(config, beatInterval) {
    var bps = config.bpm / 60;
    var beatSec = 1 / bps;
    var loopLength = 8;
    var loopDur = loopLength * beatSec;
    var freqs = config.baseFreqs;

    function scheduleLoop(startTime) {
      // ---- 底鼓（密集）----
      var kickPattern = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5];
      kickPattern.forEach(function(beat) {
        var t = startTime + beat * beatSec;
        var kick = makeKick(t);
        currentMusicNodes.push(kick);
      });

      // ---- 快速军鼓 ----
      for (var i = 0; i < 8; i++) {
        if (i % 2 === 1) {
          var t = startTime + i * beatSec;
          var snare = makeSnare(t);
          currentMusicNodes.push(snare);
        }
      }

      // ---- 疯狂 hi-hat ----
      for (var j = 0; j < 64; j++) {
        var t = startTime + j * beatSec * 0.125;
        var vel = (j % 8 === 0) ? 0.35 : 0.08;
        var hat = makeHiHat(t, vel);
        currentMusicNodes.push(hat);
      }

      // ---- 低音线（快速推进）----
      var epicBass = [
        {n:0, b:0, d:0.5}, {n:2, b:0.5, d:0.5}, {n:4, b:1, d:0.5}, {n:3, b:1.5, d:0.5},
        {n:1, b:2, d:0.5}, {n:0, b:2.5, d:0.5}, {n:2, b:3, d:1},
        {n:4, b:4, d:0.5}, {n:3, b:4.5, d:0.5}, {n:1, b:5, d:0.5}, {n:0, b:5.5, d:0.5},
        {n:2, b:6, d:0.5}, {n:4, b:6.5, d:0.5}, {n:0, b:7, d:1}
      ];
      epicBass.forEach(function(note) {
        var t = startTime + note.b * beatSec;
        var freq = freqs[note.n] * 0.5;
        var bass = makeSynthBass(t, freq, note.d * beatSec * 0.85);
        currentMusicNodes.push(bass);
      });

      // ---- 史诗铅声 ----
      var epicLead = [
        {n:4, b:0, d:1}, {n:3, b:1, d:0.5}, {n:4, b:1.5, d:0.5},
        {n:2, b:2, d:1}, {n:1, b:3, d:1},
        {n:4, b:4, d:0.5}, {n:4, b:4.5, d:0.5}, {n:3, b:5, d:1},
        {n:2, b:6, d:0.5}, {n:4, b:6.5, d:0.5}, {n:0, b:7, d:1}
      ];
      epicLead.forEach(function(note) {
        var t = startTime + note.b * beatSec;
        var freq = freqs[note.n] * 8;
        var lead = makeEpicLead(t, freq, note.d * beatSec * 0.9);
        currentMusicNodes.push(lead);
      });

      // ---- 和声层 ----
      for (var k = 0; k < 4; k++) {
        var t = startTime + k * 2 * beatSec;
        var harmony = makeHarmonyLayer(t, freqs, 2 * beatSec * 0.95);
        currentMusicNodes.push(harmony);
      }
    }

    var startT = ctx.currentTime + 0.1;
    scheduleLoop(startT);

    var loopTimer = setInterval(function() {
      if (!ctx) { clearInterval(loopTimer); return; }
      if (transportPaused) return;
      startT += loopDur;
      scheduleLoop(startT);
    }, loopDur * 1000 - 100);

    currentMusicNodes.push({ stop: function() { clearInterval(loopTimer); } });
  }

  // ============================================================
  // 基础音色合成函数
  // ============================================================

  // 底鼓
  function makeKick(time) {
    var g = createGainNode(0);
    var osc = createOsc('sine', 80);
    osc.frequency.exponentialRampToValueAtTime(40, time + 0.08);
    g.gain.setValueAtTime(1, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.25);
    osc.connect(g);
    g.connect(musicGain);
    osc.start(time);
    osc.stop(time + 0.3);
    return osc;
  }

  // 军鼓
  function makeSnare(time) {
    var noise = makeWhiteNoise(time, 0.15, 0.25, musicGain);
    var osc = createOsc('triangle', 180);
    var g = createGainNode(0);
    g.gain.setValueAtTime(0.6, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
    osc.connect(g);
    g.connect(musicGain);
    osc.start(time);
    osc.stop(time + 0.15);
    return noise;
  }

  // hi-hat
  function makeHiHat(time, volume) {
    var vol = volume || 0.12;
    return makeWhiteNoise(time, vol, 0.04, musicGain);
  }

  // 白噪声
  function makeWhiteNoise(time, volume, duration, destination) {
    var bufSize = ctx.sampleRate * duration;
    var buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1);
    }
    var source = ctx.createBufferSource();
    source.buffer = buf;

    var hpf = createFilter('highpass', 2000, 1);
    var g = createGainNode(0);
    g.gain.setValueAtTime(volume, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + duration);

    source.connect(hpf);
    hpf.connect(g);
    g.connect(destination);
    source.start(time);
    return source;
  }

  // 低音（ambient风格）
  function makeBass(time, freq, dur) {
    var osc = createOsc('sawtooth', freq);
    var lpf = createFilter('lowpass', 400, 2);
    var g = createGainNode(0);
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(0.5, time + 0.02);
    g.gain.linearRampToValueAtTime(0.35, time + dur * 0.5);
    g.gain.linearRampToValueAtTime(0, time + dur);
    osc.connect(lpf);
    lpf.connect(g);
    g.connect(musicGain);
    osc.start(time);
    osc.stop(time + dur + 0.1);
    return osc;
  }

  // 合成器低音（舞曲/史诗风格）
  function makeSynthBass(time, freq, dur) {
    var osc1 = createOsc('sawtooth', freq);
    var osc2 = createOsc('square', freq * 1.003);
    var lpf = createFilter('lowpass', 600, 8);
    lpf.frequency.setValueAtTime(600, time);
    lpf.frequency.exponentialRampToValueAtTime(200, time + dur);
    var g = createGainNode(0);
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(0.45, time + 0.01);
    g.gain.linearRampToValueAtTime(0.3, time + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, time + dur);
    var g2 = createGainNode(0.5);
    osc1.connect(g);
    osc2.connect(g2);
    g2.connect(lpf);
    g.connect(lpf);
    lpf.connect(musicGain);
    osc1.start(time); osc2.start(time);
    osc1.stop(time + dur + 0.1);
    osc2.stop(time + dur + 0.1);
    return osc1;
  }

  // 衬底 pad
  function makePad(time, freq, dur) {
    var osc1 = createOsc('sine', freq);
    var osc2 = createOsc('sine', freq * 1.005);
    var g = createGainNode(0);
    applyADSR(g, time, 0.3, 0.5, 0.4, 0.6, dur);
    osc1.connect(g);
    osc2.connect(g);
    g.connect(musicGain);
    osc1.start(time); osc2.start(time);
    osc1.stop(time + dur + 0.7);
    osc2.stop(time + dur + 0.7);
    return osc1;
  }

  // 氛围层
  function makeAtmosphere(time, freq, dur) {
    var osc = createOsc('sine', freq);
    osc.detune.value = 1200; // 高八度
    var g = createGainNode(0);
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(0.08, time + 1);
    g.gain.linearRampToValueAtTime(0.08, time + dur - 1);
    g.gain.linearRampToValueAtTime(0, time + dur);
    osc.connect(g);
    g.connect(musicGain);
    osc.start(time);
    osc.stop(time + dur + 0.1);
    return osc;
  }

  // 合成器铅声
  function makeSynthLead(time, freq, dur) {
    var osc = createOsc('sawtooth', freq);
    var osc2 = createOsc('square', freq * 1.007);
    var lpf = createFilter('lowpass', 2000, 5);
    lpf.frequency.setValueAtTime(2000, time);
    lpf.frequency.exponentialRampToValueAtTime(800, time + dur);
    var g = createGainNode(0);
    applyADSR(g, time, 0.01, 0.1, 0.7, 0.15, dur);
    var g2 = createGainNode(0.3);
    osc.connect(lpf); osc2.connect(g2); g2.connect(lpf);
    lpf.connect(g);
    g.connect(musicGain);
    osc.start(time); osc2.start(time);
    osc.stop(time + dur + 0.2);
    osc2.stop(time + dur + 0.2);
    return osc;
  }

  // 史诗铅声（带调制）
  function makeEpicLead(time, freq, dur) {
    var osc = createOsc('sawtooth', freq);
    var modOsc = createOsc('sine', 5);
    var modGain = createGainNode(freq * 0.03);
    modOsc.connect(modGain);
    modGain.connect(osc.frequency);
    var lpf = createFilter('lowpass', 4000, 3);
    var g = createGainNode(0);
    applyADSR(g, time, 0.02, 0.15, 0.8, 0.2, dur);
    osc.connect(lpf);
    lpf.connect(g);
    g.connect(musicGain);
    osc.start(time); modOsc.start(time);
    osc.stop(time + dur + 0.3);
    modOsc.stop(time + dur + 0.3);
    return osc;
  }

  // 和声层
  function makeHarmonyLayer(time, freqs, dur) {
    var osc = createOsc('sine', freqs[2] * 4);
    var osc2 = createOsc('sine', freqs[4] * 4);
    var g = createGainNode(0);
    applyADSR(g, time, 0.1, 0.2, 0.3, 0.3, dur);
    osc.connect(g); osc2.connect(g);
    g.connect(musicGain);
    osc.start(time); osc2.start(time);
    osc.stop(time + dur + 0.4);
    osc2.stop(time + dur + 0.4);
    return osc;
  }

  // ============================================================
  // 音效函数
  // ============================================================

  // 收集普通音符
  function playSfxCollect(noteIndex) {
    if (!ctx) return;
    resume();
    var notes = [523.25, 587.33, 659.25, 698.46, 783.99, 880, 987.77]; // C5-B5
    var freq = notes[noteIndex % notes.length];
    var osc = createOsc('sine', freq);
    var g = createGainNode(0);
    g.gain.setValueAtTime(0, ctx.currentTime);
    g.gain.linearRampToValueAtTime(0.4, ctx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(g);
    g.connect(sfxGain);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  }

  // 收集稀有音符（双音）
  function playSfxCollectRare() {
    if (!ctx) return;
    resume();
    [[880, 0], [1108.73, 0.1]].forEach(function(pair) {
      var osc = createOsc('triangle', pair[0]);
      var g = createGainNode(0);
      var t = ctx.currentTime + pair[1];
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.5, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.connect(g);
      g.connect(sfxGain);
      osc.start(t);
      osc.stop(t + 0.45);
    });
  }

  // 碰撞音效
  function playSfxHit() {
    if (!ctx) return;
    resume();
    // 低频冲击 + 失真噪声
    var osc = createOsc('sawtooth', 100);
    osc.frequency.exponentialRampToValueAtTime(30, ctx.currentTime + 0.15);
    var dist = ctx.createWaveShaper();
    dist.curve = makeDistortionCurve(200);
    var g = createGainNode(0.8);
    g.gain.setValueAtTime(0.8, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(dist);
    dist.connect(g);
    g.connect(sfxGain);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);

    // 附加噪声
    makeWhiteNoise(ctx.currentTime, 0.6, 0.2, sfxGain);
  }

  // 技能 A - 音盾
  function playSfxShield() {
    if (!ctx) return; resume();
    var t = ctx.currentTime;
    [200, 400, 600].forEach(function(freq, i) {
      var osc = createOsc('sine', freq);
      var g = createGainNode(0);
      g.gain.setValueAtTime(0, t + i * 0.05);
      g.gain.linearRampToValueAtTime(0.3, t + i * 0.05 + 0.1);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.05 + 0.5);
      osc.connect(g); g.connect(sfxGain);
      osc.start(t + i * 0.05);
      osc.stop(t + i * 0.05 + 0.55);
    });
  }

  // 技能 S - 慢拍
  function playSfxSlow() {
    if (!ctx) return; resume();
    var osc = createOsc('sine', 440);
    osc.frequency.linearRampToValueAtTime(220, ctx.currentTime + 0.5);
    var g = createGainNode(0.4);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc.connect(g); g.connect(sfxGain);
    osc.start(); osc.stop(ctx.currentTime + 0.65);
  }

  // 技能 D - 冲刺
  function playSfxDash() {
    if (!ctx) return; resume();
    var osc = createOsc('sawtooth', 300);
    osc.frequency.linearRampToValueAtTime(600, ctx.currentTime + 0.15);
    var lpf = createFilter('lowpass', 1500, 3);
    var g = createGainNode(0.45);
    g.gain.setValueAtTime(0.45, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(lpf); lpf.connect(g); g.connect(sfxGain);
    osc.start(); osc.stop(ctx.currentTime + 0.3);
  }

  // 技能 F - 音爆
  function playSfxBurst() {
    if (!ctx) return; resume();
    var t = ctx.currentTime;
    // 扫频爆炸
    var osc = createOsc('sawtooth', 60);
    osc.frequency.exponentialRampToValueAtTime(800, t + 0.08);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.4);
    var g = createGainNode(0.9);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    var dist = ctx.createWaveShaper();
    dist.curve = makeDistortionCurve(400);
    osc.connect(dist); dist.connect(g); g.connect(sfxGain);
    osc.start(t); osc.stop(t + 0.55);
    makeWhiteNoise(t, 0.8, 0.3, sfxGain);
  }

  // 完美节拍音效
  function playSfxPerfect() {
    if (!ctx) return; resume();
    var t = ctx.currentTime;
    [880, 1108.73, 1318.51].forEach(function(freq, i) {
      var osc = createOsc('sine', freq);
      var g = createGainNode(0);
      var start = t + i * 0.06;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.35, start + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
      osc.connect(g); g.connect(sfxGain);
      osc.start(start); osc.stop(start + 0.45);
    });
  }

  // 通关音效
  function playSfxWin() {
    if (!ctx) return; resume();
    var t = ctx.currentTime;
    var melody = [523.25, 659.25, 783.99, 1046.5];
    melody.forEach(function(freq, i) {
      var osc = createOsc('triangle', freq);
      var g = createGainNode(0);
      var start = t + i * 0.18;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.4, start + 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.5);
      osc.connect(g); g.connect(sfxGain);
      osc.start(start); osc.stop(start + 0.55);
    });
  }

  // 失败音效
  function playSfxFail() {
    if (!ctx) return; resume();
    var t = ctx.currentTime;
    var osc = createOsc('sawtooth', 220);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.6);
    var g = createGainNode(0.5);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    osc.connect(g); g.connect(sfxGain);
    osc.start(t); osc.stop(t + 0.75);
  }

  // 按键无效提示
  function playSfxInvalid() {
    if (!ctx) return; resume();
    var osc = createOsc('square', 110);
    var g = createGainNode(0.15);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
    osc.connect(g); g.connect(sfxGain);
    osc.start(); osc.stop(ctx.currentTime + 0.12);
  }

  // 强拍脉冲音
  function playSfxBeat(isStrong) {
    if (!ctx) return;
    if (isStrong) {
      var osc = createOsc('sine', 200);
      var g = createGainNode(0.15);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
      osc.connect(g); g.connect(sfxGain);
      osc.start(); osc.stop(ctx.currentTime + 0.1);
    }
  }

  // 失真曲线
  function makeDistortionCurve(amount) {
    var samples = 256;
    var curve = new Float32Array(samples);
    for (var i = 0; i < samples; i++) {
      var x = (i * 2) / samples - 1;
      curve[i] = ((Math.PI + amount) * x) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  // ---------- 音量控制 ----------
  function setMasterVolume(val) {
    settings.master = val;
    if (masterGain) masterGain.gain.value = muted ? 0 : val;
    syncExternalMusicVolume();
    saveSettings();
  }

  function setMusicVolume(val) {
    settings.music = val;
    if (musicGain) musicGain.gain.value = val;
    syncExternalMusicVolume();
    saveSettings();
  }

  function setSfxVolume(val) {
    settings.sfx = val;
    if (sfxGain) sfxGain.gain.value = val;
    saveSettings();
  }

  function toggleMute() {
    muted = !muted;
    if (masterGain) {
      masterGain.gain.value = muted ? 0 : settings.master;
    }
    syncExternalMusicVolume();
    if (muted && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch(e) {}
    }
    saveSettings();
    return muted;
  }

  function getMuted() { return muted; }
  function getSettings() { return settings; }

  // ---------- 持久化 ----------
  function saveSettings() {
    try {
      localStorage.setItem('beatrunner_audio', JSON.stringify({
        master: settings.master,
        music: settings.music,
        sfx: settings.sfx,
        muted: muted
      }));
    } catch(e) {}
  }

  function loadSettings() {
    try {
      var saved = localStorage.getItem('beatrunner_audio');
      if (saved) {
        var data = JSON.parse(saved);
        settings.master = typeof data.master === 'number' ? data.master : 0.8;
        settings.music  = typeof data.music === 'number' ? data.music : 0.7;
        settings.sfx    = typeof data.sfx === 'number' ? data.sfx : 0.9;
        muted = data.muted === true;
        if (masterGain) masterGain.gain.value = muted ? 0 : settings.master;
        if (musicGain)  musicGain.gain.value  = settings.music;
        if (sfxGain)    sfxGain.gain.value     = settings.sfx;
        syncExternalMusicVolume();
      }
    } catch(e) {}
  }

  // 获取当前 AudioContext 时间
  function getCurrentTime() {
    return ctx ? ctx.currentTime : 0;
  }

  function getSongPosition() {
    if (!ctx || !musicTransport) {
      return { running:false, beatFloat:0, bar:0, section:'INTRO', intensity:0.5 };
    }
    var clockTime = musicTransport.mode === 'external' && musicAudio
      ? Math.max(0, musicAudio.currentTime - musicTransport.audioStartOffset)
      : Math.max(0, ctx.currentTime - musicTransport.startTime);
    var beatFloat = clockTime / musicTransport.beatSec;
    var meta = getBeatMeta(musicTransport.config, Math.floor(beatFloat));
    return {
      running: !transportPaused && (!musicAudio || !musicTransport.mode || musicTransport.mode !== 'external' || !musicAudio.paused),
      beatFloat: beatFloat,
      bar: meta.bar,
      section: meta.section,
      intensity: meta.intensity,
      lyric: meta.lyric,
      songTitle: meta.songTitle
    };
  }

  function getSongInfo(level) {
    var cfg = levelMusicConfigs[level] || levelMusicConfigs[1];
    return { title:cfg.title, hook:cfg.hook, bpm:cfg.bpm };
  }

  // 获取BPM
  function getLevelBPM(level) {
    var cfg = levelMusicConfigs[level];
    return cfg ? cfg.bpm : 100;
  }

  // ---------- 公开接口 ----------
  return {
    init: init,
    resume: resume,
    pause: pause,
    stopMusic: stopMusic,
    playLevelMusic: playLevelMusic,
    getLevelBPM: getLevelBPM,
    getCurrentTime: getCurrentTime,
    getSongPosition: getSongPosition,
    getSongInfo: getSongInfo,
    setPerformanceIntensity: setPerformanceIntensity,
    duckMusic: duckMusic,
    // 音效
    playSfxCollect: playSfxCollect,
    playSfxCollectRare: playSfxCollectRare,
    playSfxHit: playSfxHit,
    playSfxShield: playSfxShield,
    playSfxSlow: playSfxSlow,
    playSfxDash: playSfxDash,
    playSfxBurst: playSfxBurst,
    playSfxPerfect: playSfxPerfect,
    playSfxWin: playSfxWin,
    playSfxFail: playSfxFail,
    playSfxInvalid: playSfxInvalid,
    playSfxBeat: playSfxBeat,
    // 音量
    setMasterVolume: setMasterVolume,
    setMusicVolume: setMusicVolume,
    setSfxVolume: setSfxVolume,
    toggleMute: toggleMute,
    getMuted: getMuted,
    getSettings: getSettings
  };
})();
