/* ============================================================
   Beat Runner - 入口文件 (main.js)
   初始化所有子系统，启动加载流程
   ============================================================ */

(function() {
  'use strict';

  function showBootError(error) {
    console.error('[Beat Runner Boot]', error);
    var loading = document.getElementById('screen-loading');
    var story = document.getElementById('screen-story');
    var text = document.getElementById('loading-text');
    if (loading) loading.classList.add('active');
    if (story) {
      story.classList.remove('active');
      story.setAttribute('aria-hidden', 'true');
    }
    if (text) {
      text.textContent = '启动失败：' + (error && error.message ? error.message : '文件不完整') + '。请将 index.html、css 和 js 文件夹一起解压。';
      text.classList.add('loading-error');
    }
  }

  // ============================================================
  // 页面加载完成后初始化
  // ============================================================
  document.addEventListener('DOMContentLoaded', function() {
    try {
      if (!window.BeatGame || !window.BeatUI || !window.BeatAudio || !window.BeatLevels) {
        throw new Error('缺少必要脚本');
      }

      // 1. 初始化 Canvas
      BeatGame.initCanvas();

      // 2. 初始化 UI（事件绑定等）
      BeatUI.init();

      // 3. 初始化鼠标控制
      BeatUI.initMouseControl();

      // 4. 先播放三页故事序章；序章结束后再进入加载页和标题页。
      // 音频仍然等玩家点击“进入音轨”后初始化，避免触发浏览器自动播放限制。
      BeatUI.startStory();
    } catch (error) {
      showBootError(error);
    }

  });

  // ============================================================
  // 标题页背景动画（Canvas 上画粒子）
  // ============================================================
  var titleAnimRaf = null;
  var titleParticles = [];

  function startTitleAnimation() {
    // 只在非游戏状态运行标题粒子
    if (titleAnimRaf) return;

    var canvas = document.getElementById('gameCanvas');
    var ctx = canvas.getContext('2d');

    // 初始化一批背景粒子
    titleParticles = [];
    for (var i = 0; i < 80; i++) {
      titleParticles.push(makeTitleParticle());
    }

    function loop() {
      if (BeatGame.isRunning()) {
        // 游戏开始后停止标题动画
        titleAnimRaf = null;
        return;
      }

      var W = canvas.width = window.innerWidth;
      var H = canvas.height = window.innerHeight;

      // 深色背景
      ctx.fillStyle = 'rgba(5,5,16,0.25)';
      ctx.fillRect(0, 0, W, H);

      // 更新并绘制粒子
      for (var i = titleParticles.length - 1; i >= 0; i--) {
        var p = titleParticles[i];
        p.y -= p.vy;
        p.x += Math.sin(p.phase + p.y * 0.01) * 0.5;
        p.phase += 0.02;
        p.alpha -= 0.004;

        if (p.alpha <= 0 || p.y < -10) {
          titleParticles[i] = makeTitleParticle();
          titleParticles[i].y = H + 5;
          titleParticles[i].alpha = 0;
          continue;
        }

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.shadowColor = p.color;
        ctx.shadowBlur  = 6;
        ctx.fillStyle   = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 简单的赛道线条暗示
      drawTitleTrack(ctx, W, H);

      titleAnimRaf = requestAnimationFrame(loop);
    }

    titleAnimRaf = requestAnimationFrame(loop);
  }

  function stopTitleAnimation() {
    if (titleAnimRaf) {
      cancelAnimationFrame(titleAnimRaf);
      titleAnimRaf = null;
    }
  }

  function makeTitleParticle() {
    var colors = ['#00d4ff', '#b455ff', '#ff2d78', '#39ff14', '#ffd700'];
    return {
      x: Math.random() * window.innerWidth,
      y: window.innerHeight + Math.random() * 100,
      vy: 0.3 + Math.random() * 1.2,
      r: 1 + Math.random() * 3,
      alpha: 0.3 + Math.random() * 0.6,
      color: colors[Math.floor(Math.random() * colors.length)],
      phase: Math.random() * Math.PI * 2
    };
  }

  function drawTitleTrack(ctx, W, H) {
    var vanishX = W * 0.5;
    var vanishY = H * 0.6;
    var floorY  = H + 50;
    var trackHalfW = W * 0.5;

    ctx.save();
    ctx.strokeStyle = 'rgba(0,212,255,0.08)';
    ctx.lineWidth = 1.5;

    // 两侧边线
    ctx.beginPath();
    ctx.moveTo(vanishX, vanishY);
    ctx.lineTo(vanishX - trackHalfW, floorY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(vanishX, vanishY);
    ctx.lineTo(vanishX + trackHalfW, floorY);
    ctx.stroke();

    ctx.restore();
  }

  // 返回主菜单时允许重新启动标题背景动画
  window.BeatMain = {
    startTitleAnimation: startTitleAnimation,
    stopTitleAnimation: stopTitleAnimation
  };

  // ============================================================
  // 全局错误处理（防止未捕获的错误破坏游戏循环）
  // ============================================================
  window.addEventListener('error', function(e) {
    console.error('[Beat Runner Error]', e.message, e.filename, e.lineno);
    var loadingText = document.getElementById('loading-text');
    if (loadingText && BeatUI.getCurrentScreen() === 'loading') {
      loadingText.textContent = '启动失败：' + e.message + '。请确认 css 与 js 文件夹完整。';
      loadingText.style.color = '#ff5c8a';
    }
  });

  window.addEventListener('unhandledrejection', function(e) {
    console.error('[Beat Runner Promise]', e.reason);
    if (BeatUI.getCurrentScreen() === 'loading') showBootError(e.reason);
  });

  // ============================================================
  // 页面可见性变化时自动暂停
  // ============================================================
  document.addEventListener('visibilitychange', function() {
    if (document.hidden && BeatGame.isRunning() && !BeatGame.isPaused()) {
      BeatGame.pauseGame();
      BeatUI.showScreen('pause');
    }
  });

})();
