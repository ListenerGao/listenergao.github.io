/* global Fluid */
// 同源访问计数脚本：覆盖 Fluid 主题默认的 openkounter.js
// 仅发起 1 次 POST /count 请求（由 Cloudflare Pages Functions + D1 响应），
// 同步填充页脚总访问量 / 总访客数与文章顶部阅读次数，不阻塞首屏渲染。

(function (window, document) {
  'use strict';

  var UV_KEY = 'lg_uv_ts';
  var UV_TTL_MS = 24 * 60 * 60 * 1000;

  var pvCtn = document.getElementById('openkounter-site-pv-container');
  var uvCtn = document.getElementById('openkounter-site-uv-container');
  var pageCtn = document.getElementById('openkounter-page-views-container');

  if (!pvCtn && !uvCtn && !pageCtn) return;

  function checkNewUv() {
    var now = Date.now();
    try {
      var prev = parseInt(window.localStorage.getItem(UV_KEY) || '0', 10);
      if (prev && now - prev < UV_TTL_MS) return false;
      window.localStorage.setItem(UV_KEY, String(now));
      return true;
    } catch (e) {
      return false;
    }
  }

  var host = window.location.hostname;
  var isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  var dnt = Boolean(window.Fluid && Fluid.ctx && Fluid.ctx.dnt);
  var readonly = isLocal || dnt;

  var rawPath = window.location.pathname || '/';
  try {
    rawPath = decodeURI(rawPath);
  } catch (e) {
    // 保持原路径
  }

  var payload = {
    path: rawPath,
    isNewUv: readonly ? false : checkNewUv(),
    needPage: Boolean(pageCtn),
    readonly: readonly
  };

  function show(ctn, valId, value, addPostMeta) {
    if (!ctn || typeof value !== 'number') return;
    var el = document.getElementById(valId);
    if (!el) return;
    el.textContent = String(value);
    if (addPostMeta && !ctn.classList.contains('post-meta')) {
      ctn.classList.add('post-meta');
    }
    ctn.style.display = 'inline';
  }

  window
    .fetch('/count', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    })
    .then(function (resp) {
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      return resp.json();
    })
    .then(function (data) {
      if (!data) return;
      show(pvCtn, 'openkounter-site-pv', data.site_pv, false);
      show(uvCtn, 'openkounter-site-uv', data.site_uv, false);
      show(pageCtn, 'openkounter-page-views', data.page_pv, true);
    })
    .catch(function () {
      // 备份站（如 GitHub Pages）或离线状态下静默隐藏计数容器，不影响阅读
    });
})(window, document);
