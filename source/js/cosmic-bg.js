/* ==========================================================================
   cosmic-bg.js — 全屏 6 层深空动态背景引擎
   像素级复刻 https://stormzhang.ai/ppt/wx-share-2026-08-13/ 背景：
     Layer 1: 极夜底色 #050510（由 #cosmic-bg-root 承担）
     Layer 2: 60s 漂移星云层（.cosmic-nebula，4 层 radial-gradient）
     Layer 3: Canvas 2D 程序化银河（5 Pass + 4 重模糊合成）+ 三色闪烁星芒 + 流星雨
     Layer 4: SVG 胶片噪点层（.cosmic-grain，opacity 0.03）
     Layer 5: 四角暗角晕影（.cosmic-vignette）
     Layer 6: 右侧半透明青绿 3D 旋转地球（WebGL cobe + 渐隐蒙版 + 青绿光晕）
   支持 prefers-reduced-motion 静态帧降级与切后台暂停 rAF。
   ========================================================================== */
(function () {
  'use strict';

  var prefersReducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- 1. 挂载全屏背景 DOM 结构 ----------
  var root = document.createElement('div');
  root.id = 'cosmic-bg-root';
  root.setAttribute('aria-hidden', 'true');

  var nebula = document.createElement('div');
  nebula.className = 'cosmic-nebula';
  root.appendChild(nebula);

  var canvas = document.createElement('canvas');
  canvas.className = 'cosmic-starfield';
  root.appendChild(canvas);

  var grain = document.createElement('div');
  grain.className = 'cosmic-grain';
  root.appendChild(grain);

  var vignette = document.createElement('div');
  vignette.className = 'cosmic-vignette';
  root.appendChild(vignette);

  var globeGlow = document.createElement('div');
  globeGlow.className = 'cosmic-globe-glow';
  root.appendChild(globeGlow);

  var globeWrap = document.createElement('div');
  globeWrap.className = 'cosmic-globe-wrap';
  var globeCanvas = document.createElement('canvas');
  globeCanvas.className = 'cosmic-globe-canvas';
  globeCanvas.width = 1600;
  globeCanvas.height = 1600;
  globeWrap.appendChild(globeCanvas);
  root.appendChild(globeWrap);

  if (document.body.firstChild) {
    document.body.insertBefore(root, document.body.firstChild);
  } else {
    document.body.appendChild(root);
  }

  // ---------- 2. Canvas 2D 银河 + 闪烁星芒 + 流星雨 ----------
  var ctx = canvas.getContext('2d');
  var stars = [];
  var meteors = [];
  var milkyCanvas = document.createElement('canvas');
  var milkyCtx = milkyCanvas.getContext('2d');
  var milkyPad = 80;
  var tmp1 = document.createElement('canvas');
  var c1 = tmp1.getContext('2d');
  var tmp2 = document.createElement('canvas');
  var c2 = tmp2.getContext('2d');
  var milkyOffset = 0;
  var starRafId = null;

  function dot(targetCtx, x, y, r, style) {
    targetCtx.beginPath();
    targetCtx.arc(x, y, r, 0, Math.PI * 2);
    targetCtx.fillStyle = style;
    targetCtx.fill();
  }

  function hash(n) {
    var x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function noise1D(x) {
    var i = Math.floor(x);
    var f = x - i;
    var u = f * f * (3 - 2 * f);
    return hash(i) * (1 - u) + hash(i + 1) * u;
  }

  function fbm(x, octaves) {
    var val = 0;
    var amp = 0.5;
    var freq = 1;
    for (var o = 0; o < octaves; o++) {
      val += amp * noise1D(x * freq);
      amp *= 0.5;
      freq *= 2.1;
    }
    return val;
  }

  function milkyPath(t, w, h) {
    var x = -w * 0.1 + w * 1.2 * t;
    var wobble = fbm(t * 8, 4) * h * 0.06 - h * 0.03;
    var curve = Math.sin(t * Math.PI * 1.1) * h * 0.1;
    var y = h * 0.9 + h * -0.95 * t + curve + wobble;
    return [x, y];
  }

  function drawMilkyWay() {
    var w = milkyCanvas.width;
    var h = milkyCanvas.height;
    milkyCtx.clearRect(0, 0, w, h);
    tmp1.width = w;
    tmp1.height = h;
    tmp2.width = w;
    tmp2.height = h;

    var steps = 1200;
    var i, j, t, pt, cx, cy, intensity, ri, ang, dist, px, py, sz, a;

    // Pass A: diffuse nebula glow
    for (i = 0; i < steps; i++) {
      t = i / steps;
      pt = milkyPath(t, w, h);
      cx = pt[0];
      cy = pt[1];
      intensity = Math.pow(Math.sin(t * Math.PI), 0.5);
      var bandW = (160 + intensity * 140) * (0.7 + fbm(t * 5 + 10, 3) * 0.6);

      for (j = 0; j < 5; j++) {
        ri = i * 40 + j;
        ang = hash(ri) * Math.PI * 2;
        dist = Math.pow(hash(ri + 2000), 0.4) * bandW;
        px = cx + Math.cos(ang) * dist;
        py = cy + Math.sin(ang) * dist * 0.45;
        sz = hash(ri + 4000) * 12 + 6;
        var falloff = 1 - dist / bandW;
        a = falloff * falloff * 0.04 * intensity;

        var cRoll = hash(ri + 6000);
        var r, g, b;
        if (cRoll < 0.4) {
          r = 80; g = 100; b = 180;
        } else if (cRoll < 0.7) {
          r = 100; g = 80; b = 160;
        } else {
          r = 60; g = 90; b = 150;
        }
        dot(c1, px, py, sz, 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')');
      }
    }

    // Pass B: core cloud + color temperature
    for (i = 0; i < steps; i++) {
      t = i / steps;
      pt = milkyPath(t, w, h);
      cx = pt[0];
      cy = pt[1];
      intensity = Math.pow(Math.sin(t * Math.PI), 0.7);
      var densityNoise = fbm(t * 12, 4);
      var coreW = (70 + intensity * 80) * (0.6 + densityNoise * 0.8);

      for (j = 0; j < 30; j++) {
        ri = i * 120 + j + 20000;
        ang = hash(ri) * Math.PI * 2;
        dist = Math.pow(hash(ri + 1000), 0.65) * coreW;
        px = cx + Math.cos(ang) * dist;
        py = cy + Math.sin(ang) * dist * 0.4;
        var distR = dist / coreW;

        sz = hash(ri + 3000) * 1.8 + 0.2;
        a = Math.pow(1 - distR, 1.2) * 0.12 * intensity * (0.5 + densityNoise * 0.5);

        var temp = hash(ri + 5000);
        var cr, cg, cb;
        if (distR < 0.3) {
          if (temp < 0.3) { cr = 255; cg = 240; cb = 220; }
          else if (temp < 0.6) { cr = 240; cg = 220; cb = 200; }
          else { cr = 255; cg = 250; cb = 245; }
        } else if (distR < 0.6) {
          if (temp < 0.4) { cr = 210; cg = 220; cb = 255; }
          else if (temp < 0.7) { cr = 200; cg = 200; cb = 240; }
          else { cr = 230; cg = 225; cb = 250; }
        } else {
          if (temp < 0.5) { cr = 160; cg = 180; cb = 240; }
          else { cr = 140; cg = 160; cb = 220; }
        }
        dot(c2, px, py, sz, 'rgba(' + cr + ',' + cg + ',' + cb + ',' + a + ')');
      }
    }

    // Pass C: bright spine
    for (i = 0; i < steps; i++) {
      t = i / steps;
      pt = milkyPath(t, w, h);
      cx = pt[0];
      cy = pt[1];
      intensity = Math.pow(Math.sin(t * Math.PI), 1.5);
      var spineNoise = fbm(t * 15 + 5, 3);
      var spineW = (12 + intensity * 18) * (0.5 + spineNoise * 0.5);

      for (j = 0; j < 8; j++) {
        ri = i * 50 + j + 60000;
        ang = hash(ri) * Math.PI * 2;
        dist = Math.pow(hash(ri + 700), 1.5) * spineW;
        px = cx + Math.cos(ang) * dist;
        py = cy + Math.sin(ang) * dist * 0.35;
        sz = hash(ri + 800) * 0.9 + 0.2;
        a = Math.pow(1 - dist / spineW, 1.5) * 0.2 * intensity * (0.6 + spineNoise * 0.4);
        dot(c2, px, py, sz, 'rgba(245,240,255,' + a + ')');
      }
    }

    // Pass D: dust lanes
    c2.globalCompositeOperation = 'destination-out';
    for (i = 0; i < steps; i++) {
      t = i / steps;
      pt = milkyPath(t, w, h);
      cx = pt[0];
      cy = pt[1];
      intensity = Math.sin(t * Math.PI);

      var dustDensity = fbm(t * 10 + 3.7, 4);
      if (dustDensity > 0.45) {
        var offset = (fbm(t * 20, 3) - 0.5) * 30;
        sz = (dustDensity - 0.45) * 80 + 3;
        a = intensity * (dustDensity - 0.45) * 0.8;
        dot(c2, cx + offset, cy + offset * 0.3, sz, 'rgba(0,0,0,' + a + ')');
      }
    }
    c2.globalCompositeOperation = 'source-over';

    // Pass E: bright embedded stars
    for (i = 0; i < 300; i++) {
      t = hash(i + 90000);
      pt = milkyPath(t, w, h);
      cx = pt[0];
      cy = pt[1];
      intensity = Math.pow(Math.sin(t * Math.PI), 0.5);
      var spread = (30 + intensity * 40) * (0.5 + hash(i + 91000) * 0.5);
      ang = hash(i + 92000) * Math.PI * 2;
      dist = Math.pow(hash(i + 93000), 0.8) * spread;
      px = cx + Math.cos(ang) * dist;
      py = cy + Math.sin(ang) * dist * 0.4;
      sz = hash(i + 94000) * 1.5 + 0.5;
      a = (1 - dist / spread) * intensity * 0.5;

      dot(c2, px, py, sz, 'rgba(240,245,255,' + a + ')');
      if (sz > 1.2) {
        dot(c2, px, py, sz * 2.5, 'rgba(200,220,255,' + a * 0.08 + ')');
      }
    }

    // Composite: nebula glow + detail
    function blend(src, alpha, blur) {
      milkyCtx.globalAlpha = alpha;
      milkyCtx.filter = 'blur(' + blur + 'px)';
      milkyCtx.drawImage(src, 0, 0);
    }
    blend(tmp1, 0.45, 16);
    blend(tmp1, 0.45, 8);
    blend(tmp2, 0.5, 1.5);
    blend(tmp2, 0.25, 5);
    milkyCtx.filter = 'none';
    milkyCtx.globalAlpha = 1;
  }

  function createStars() {
    stars = [];
    var density = 0.00012;
    var count = Math.floor(canvas.width * canvas.height * density);
    for (var i = 0; i < count; i++) {
      var type = Math.random();
      var r, color, twinkleSpeed;

      if (type < 0.6) {
        r = Math.random() * 0.8 + 0.2;
        color = [255, 255, 255];
        twinkleSpeed = Math.random() * 0.008 + 0.002;
      } else if (type < 0.85) {
        r = Math.random() * 1.0 + 0.5;
        color = [180, 220, 255];
        twinkleSpeed = Math.random() * 0.02 + 0.005;
      } else {
        r = Math.random() * 1.2 + 0.8;
        color = [56, 249, 215];
        twinkleSpeed = Math.random() * 0.015 + 0.005;
      }

      stars.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        r: r,
        baseR: r,
        baseOpacity: Math.random() * 0.5 + 0.2,
        color: color,
        twinkleSpeed: twinkleSpeed,
        twinklePhase: Math.random() * Math.PI * 2,
        driftX: (Math.random() - 0.5) * 0.8,
        driftY: (Math.random() - 0.5) * 0.4,
        flashing: false,
        flashTimer: 0,
        flashDuration: 40,
        flashPeak: 0.5,
        flashScale: 1,
        spikeAngle: Math.random() * Math.PI * 0.5
      });
    }
  }

  function spawnMeteor() {
    var w = canvas.width;
    var h = canvas.height;
    var angle = 25 + Math.random() * 15;
    var rad = (angle * Math.PI) / 180;
    var len = 60 + Math.random() * 200;
    var speed = 6 + Math.random() * 10;
    var thickness = 0.4 + Math.random() * 1.2;

    var x = -len;
    var y = Math.random() * h * 0.9;

    var travelDist = w + len + 200;
    var maxLife = Math.ceil(travelDist / (Math.cos(rad) * speed));

    meteors.push({
      x: x,
      y: y,
      rad: rad,
      len: len,
      speed: speed,
      thickness: thickness,
      life: 0,
      maxLife: maxLife
    });
  }

  function drawMeteors() {
    if (meteors.length < 5 && Math.random() < 0.025) spawnMeteor();

    meteors = meteors.filter(function (m) {
      return m.life < m.maxLife;
    });

    for (var i = 0; i < meteors.length; i++) {
      var m = meteors[i];
      m.life++;
      m.x += Math.cos(m.rad) * m.speed;
      m.y -= Math.sin(m.rad) * m.speed;

      var fadeIn = Math.min(m.life / 6, 1);
      var fadeOut = Math.max(1 - (m.life - m.maxLife + 12) / 12, 0);
      var opacity = fadeIn * fadeOut;

      var tailX = m.x - Math.cos(m.rad) * m.len;
      var tailY = m.y + Math.sin(m.rad) * m.len;

      var grad = ctx.createLinearGradient(tailX, tailY, m.x, m.y);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.7, 'rgba(255,255,255,' + opacity * 0.4 + ')');
      grad.addColorStop(1, 'rgba(255,255,255,' + opacity * 0.9 + ')');

      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(m.x, m.y);
      ctx.strokeStyle = grad;
      ctx.lineWidth = m.thickness;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  function drawStars(once) {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    milkyOffset += 0.15;
    var mx = Math.sin(milkyOffset * 0.004) * 60 - milkyPad;
    var my = Math.cos(milkyOffset * 0.003) * 30 - milkyPad;
    ctx.drawImage(milkyCanvas, mx, my);

    var time = Date.now() * 0.001;
    var w = canvas.width;
    var h = canvas.height;

    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      s.x += s.driftX;
      s.y += s.driftY;
      if (s.x < -10) s.x = w + 10;
      if (s.x > w + 10) s.x = -10;
      if (s.y < -10) s.y = h + 10;
      if (s.y > h + 10) s.y = -10;

      var opacity =
        s.baseOpacity * (0.5 + 0.5 * Math.sin(time * s.twinkleSpeed * 60 + s.twinklePhase));
      var r = s.baseR;

      var flash = 0;
      if (s.flashing) {
        s.flashTimer++;
        var progress = s.flashTimer / s.flashDuration;
        flash = Math.sin(progress * Math.PI) * s.flashPeak;
        opacity = Math.min(1, opacity + flash * 0.8);
        r = s.baseR * (1 + flash * 0.5);
        if (s.flashTimer >= s.flashDuration) {
          s.flashing = false;
        }
      } else if (Math.random() < 0.0005) {
        s.flashing = true;
        s.flashTimer = 0;
        s.flashDuration = 25 + Math.floor(Math.random() * 50);
        s.flashPeak = 0.15 + Math.random() * 0.85;
        s.flashScale = 0.4 + Math.random() * 1.6;
      }

      var c = s.color;
      dot(ctx, s.x, s.y, r, 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + opacity + ')');
      if (r > 1.2) {
        dot(
          ctx,
          s.x,
          s.y,
          r * 3,
          'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + opacity * 0.08 + ')'
        );
      }

      if (s.flashing && flash > 0.15) {
        var sc = s.flashScale;
        var spikeLen = r * (3 + flash * 6) * sc;
        var spikeW = r * (0.2 + flash * 0.25) * sc;
        var spikeAlpha = opacity * flash * 0.6;

        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.spikeAngle);
        ctx.fillStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + spikeAlpha + ')';

        for (var k = 0; k < 4; k++) {
          ctx.beginPath();
          ctx.moveTo(0, -spikeW);
          ctx.lineTo(spikeLen, 0);
          ctx.lineTo(0, spikeW);
          ctx.lineTo(-spikeLen, 0);
          ctx.closePath();
          ctx.fill();
          ctx.rotate(Math.PI / 4);
        }
        ctx.restore();

        var glowR = r * (2.5 + flash * 4) * sc;
        var grd = ctx.createRadialGradient(s.x, s.y, r, s.x, s.y, glowR);
        grd.addColorStop(0, 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + flash * 0.15 + ')');
        grd.addColorStop(1, 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0)');
        dot(ctx, s.x, s.y, glowR, grd);
      }
    }

    drawMeteors();
    if (!once && !document.hidden) {
      starRafId = requestAnimationFrame(function () {
        drawStars(false);
      });
    } else {
      starRafId = null;
    }
  }

  function resizeStarfield() {
    if (!ctx) return;
    var w = Math.max(1, canvas.clientWidth || window.innerWidth);
    var h = Math.max(1, canvas.clientHeight || window.innerHeight);
    canvas.width = w;
    canvas.height = h;
    milkyCanvas.width = w + milkyPad * 2;
    milkyCanvas.height = h + milkyPad * 2;
    drawMilkyWay();
    createStars();
    if (prefersReducedMotion) {
      drawStars(true);
    }
  }

  if (ctx) {
    resizeStarfield();
    if (prefersReducedMotion) {
      drawStars(true);
    } else {
      starRafId = requestAnimationFrame(function () {
        drawStars(false);
      });
    }

    var resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resizeStarfield, 120);
    });
  }

  // ---------- 3. 右侧半透明青绿 3D 旋转地球（WebGL cobe） ----------
  var globe = null;
  var globeRafId = null;
  var phi = 0;

  function tickGlobe() {
    if (!globe || document.hidden) {
      globeRafId = null;
      return;
    }
    phi += 0.005;
    globe.update({ phi: phi });
    globeRafId = requestAnimationFrame(tickGlobe);
  }

  if (typeof window.createGlobe === 'function') {
    try {
      globe = window.createGlobe(globeCanvas, {
        devicePixelRatio: 2,
        width: 1600,
        height: 1600,
        dark: 1,
        diffuse: 1.2,
        mapSamples: 16000,
        mapBrightness: 3.5,
        baseColor: [0.05, 0.15, 0.2],
        markerColor: [0.17, 0.98, 0.84],
        glowColor: [0.05, 0.2, 0.3],
        markers: [],
        offset: [0, 300],
        phi: phi,
        theta: 0.15
      });

      if (prefersReducedMotion) {
        globe.update({ phi: phi });
      } else {
        globeRafId = requestAnimationFrame(tickGlobe);
      }
    } catch (err) {
      // 无 WebGL 环境时优雅隐藏地球容器，保留其余 5 层星空背景
      globeWrap.style.display = 'none';
      globeGlow.style.display = 'none';
    }
  } else {
    globeWrap.style.display = 'none';
    globeGlow.style.display = 'none';
  }

  // 切后台暂停动画省电，回到前台恢复
  document.addEventListener('visibilitychange', function () {
    if (prefersReducedMotion) return;
    if (document.hidden) {
      if (starRafId) {
        cancelAnimationFrame(starRafId);
        starRafId = null;
      }
      if (globeRafId) {
        cancelAnimationFrame(globeRafId);
        globeRafId = null;
      }
    } else {
      if (ctx && !starRafId) {
        starRafId = requestAnimationFrame(function () {
          drawStars(false);
        });
      }
      if (globe && !globeRafId) {
        globeRafId = requestAnimationFrame(tickGlobe);
      }
    }
  });
})();
