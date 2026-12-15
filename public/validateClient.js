// validateClient.js — wires the UI to app.js. Validation is 100% client-side;
// no server call, no credentials required.
(function() {
  'use strict';
  
  var SAMPLE_URL = 'https://s3.us-east-005.backblazeb2.com/aman-one/videos/jafernegery_20241019102358.mp4?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Content-Sha256=UNSIGNED-PAYLOAD&X-Amz-Credential=00579ac5e93690c0000000001%2F20261213%2Fus-east-005%2Fs3%2Faws4_request&X-Amz-Date=20261213T151614Z&X-Amz-Expires=604800&X-Amz-Signature=83e9c08e6fb154afceb3103db9c49bf9638868bb5d452badbe4525b0e49055b3&X-Amz-SignedHeaders=host&x-amz-checksum-mode=ENABLED&x-id=GetObject';
  
  var $ = function(s) { return document.querySelector(s); };
  var $$ = function(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  
  var inputEl = $('#input');
  var loadBtn = $('.load-btn');
  var validateBtn = $('#validateBtn');
  var resignBtn = $('.resign-btn');
  var statusRow = $('#status');
  var progressEl = $('#tt-progress');
  var progressFill = progressEl.querySelector('.tt-fill');
  var progressLabel = progressEl.querySelector('.tt-label');
  
  var paramValues = $$('.param .value');
  var paramCopyBtns = $$('.param .copy-btn');
  
  // Shared state for resignClient.js — set on successful validate,
  // cleared on any input change or Load.
  window.b2Parsed = null;
  
  // ── UI helpers ──────────────────────────────────────────────────────
  
  function setProgress(pct, label) {
    progressFill.style.width = pct + '%';
    progressLabel.textContent = label || '';
  }
  
  function setStatus(cls) {
    statusRow.classList.remove('valid', 'expired');
    if (cls) {
      statusRow.classList.add(cls);
    }
  }
  
  function formatDate(d) {
    if (!(d instanceof Date) || isNaN(d.getTime())) {
      return '—';
    }
    return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
  }
  
  function formatExpiresIn(seconds) {
    if (seconds == null) {
      return '—';
    }
    if (seconds < 60) {
      return seconds + 's';
    }
    if (seconds < 3600) {
      return Math.round(seconds / 60) + ' min';
    }
    if (seconds < 86400) {
      return Math.round(seconds / 3600) + ' hr';
    }
    var days = Math.round(seconds / 86400);
    return days + ' day' + (days === 1 ? '' : 's');
  }
  
  function copyText(text) {
    if (!text || text === '—') {
      return Promise.resolve(false);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text)
        .then(function() { return true; })
        .catch(function() { return false; });
    }
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return Promise.resolve(ok);
    } catch (e) {
      return Promise.resolve(false);
    }
  }
  
  function flash(btn, ok) {
    if (!btn) {
      return;
    }
    var bg = btn.style.backgroundColor;
    var fg = btn.style.color;
    btn.style.backgroundColor = ok ? 'var(--accent)' : 'var(--error)';
    btn.style.color = ok ? '#06120d' : '#fff';
    setTimeout(function() {
      btn.style.backgroundColor = bg;
      btn.style.color = fg;
    }, 700);
  }
  
  function enableCopyButtons(enabled) {
    paramCopyBtns.forEach(function(b) { b.disabled = !enabled; });
  }
  
  function populateParams(p) {
    if (!p) {
      paramValues.forEach(function(el) { el.textContent = '—'; });
      return;
    }
    var values = [
      p.bucket || '—',
      p.object || '—',
      p.region || '—',
      p.service || '—',
      p.accessKeyId || '—',
      p.version != null ? ('v' + p.version) : '—',
      p.algorithm || '—',
      p.dateSignedISO ? formatDate(new Date(p.dateSignedISO)) : '—',
      p.expiresIn != null ? formatExpiresIn(p.expiresIn) : '—',
      p.dateExpireISO ? formatDate(new Date(p.dateExpireISO)) : '—',
      p.signature || '—'
    ];
    paramValues.forEach(function(el, i) {
      el.textContent = values[i] !== undefined ? values[i] : '—';
    });
  }
  
  function updateValidateState() {
    validateBtn.disabled = inputEl.value.trim() === '';
  }
  
  function clearParsed() {
    window.b2Parsed = null;
    populateParams(null);
    enableCopyButtons(false);
    resignBtn.disabled = true;
  }
  
  // ── Actions ─────────────────────────────────────────────────────────
  
  function loadSample() {
    inputEl.value = SAMPLE_URL;
    updateValidateState();
    clearParsed();
    setProgress(0, 'Sample URL loaded · press Validate');
    setStatus(null);
  }
  
  function validate() {
    var url = inputEl.value.trim();
    if (!url) {
      return;
    }
    
    setProgress(15, 'Parsing…');
    setStatus(null);
    clearParsed();
    
    var result;
    try {
      result = window.PresignedUrl.parse(url);
    } catch (e) {
      var msg = (e && (e.code ? e.code + ': ' : '') + (e.message || 'parse error')) || 'parse error';
      setProgress(0, msg);
      return;
    }
    
    window.b2Parsed = result;
    populateParams(result);
    enableCopyButtons(true);
    validateBtn.disabled = true;
    
    var expired = window.PresignedUrl.isExpired(result);
    if (expired) {
      setStatus('expired');
      setProgress(100, 'Expired · ' + formatDate(new Date(result.dateExpireISO)));
      resignBtn.disabled = false;
    } else {
      setStatus('valid');
      setProgress(100, 'Valid · expires ' + formatDate(new Date(result.dateExpireISO)));
    }
  }
  
  // ── Wire up ─────────────────────────────────────────────────────────
  
  loadBtn.addEventListener('click', loadSample);
  validateBtn.addEventListener('click', validate);
  
  inputEl.addEventListener('input', function() {
    updateValidateState();
    clearParsed();
  });
  
  inputEl.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && !validateBtn.disabled) {
      e.preventDefault();
      validate();
    }
  });
  
  paramCopyBtns.forEach(function(btn, i) {
    btn.addEventListener('click', function() {
      copyText(paramValues[i].textContent).then(function(ok) { flash(btn, ok); });
    });
  });
  
  // Initial state
  enableCopyButtons(false);
  updateValidateState();
  resignBtn.disabled = true;
  setStatus(null);
  setProgress(0, 'Paste a URL or press Load for a sample · then Validate');
})();
