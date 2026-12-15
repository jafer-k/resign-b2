// resignClient.js — Resign + Download + copy-New-URL handlers.
// Uses window.b2Parsed from client.js — no re-parsing, no credentials
// passed from the client.
(function() {
  'use strict';
  
  var $ = function(s) { return document.querySelector(s); };
  
  var inputEl = $('#input');
  var resignBtn = $('.resign-btn');
  var downloadBtn = $('.download-btn');
  var progressEl = $('#tt-progress');
  var progressFill = progressEl.querySelector('.tt-fill');
  var progressLabel = progressEl.querySelector('.tt-label');
  var newUrlValue = $('.result-footer .value');
  var newUrlCopyBtn = $('.result-footer .copy-btn');
  
  var newUrl = null;
  var resigning = false;
  
  function setProgress(pct, label) {
    progressFill.style.width = pct + '%';
    progressLabel.textContent = label || '';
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
  
  // Endpoint comes straight from parsed.region when available; falls
  // back to extracting from parsed.url for v2 URLs or unusual hosts.
  function deriveEndpoint(p) {
    if (p.region) {
      return 'https://s3.' + p.region + '.backblazeb2.com';
    }
    try {
      var host = new URL(p.url).hostname.toLowerCase();
      var m = /\.(s3[.-][a-z0-9-]+\.backblazeb2\.com)$/i.exec(host);
      if (m) {
        return 'https://' + m[1];
      }
      if (/^s3[.-][a-z0-9-]+\.backblazeb2\.com$/i.test(host)) {
        return 'https://' + host;
      }
    } catch (e) {
      // fall through
    }
    return null;
  }
  
  function clearNewUrl() {
    newUrl = null;
    newUrlValue.textContent = '—';
    newUrlCopyBtn.disabled = true;
    downloadBtn.disabled = true;
  }
  
  function resign() {
    if (resigning) {
      return;
    }
    
    var parsed = window.b2Parsed;
    if (!parsed) {
      setProgress(0, 'Validate first to parse the URL');
      return;
    }
    
    if (!parsed.object) {
      setProgress(0, 'Resign failed: missing object key');
      return;
    }
    
    resigning = true;
    resignBtn.disabled = true;
    downloadBtn.disabled = true;
    setProgress(30, 'Resigning…');
    
    var qs = new URLSearchParams();
    qs.set('key', parsed.object);
    if (parsed.bucket) {
      qs.set('b2_bucket', parsed.bucket);
    }
    if (parsed.region) {
      qs.set('b2_region', parsed.region);
    }
    if (parsed.accessKeyId) {
      qs.set('b2_key_id', parsed.accessKeyId);
    }
    var endpoint = deriveEndpoint(parsed);
    if (endpoint) {
      qs.set('b2_endpoint', endpoint);
    }
    
    // NB: b2_app_key is never sent from the client — it lives in the
    // server's B2_APP_KEY env var. b2_key_id is the public key id that
    // signed the original URL (extracted during validation).
    
    fetch('/api/resign?' + qs.toString(), {
        headers: { 'Accept': 'application/json' }
      })
      .then(function(resp) {
        return resp.json().then(function(data) {
          if (!resp.ok) {
            throw new Error(data && data.error ? data.error : 'HTTP ' + resp.status);
          }
          return data;
        });
      })
      .then(function(data) {
        if (!data || !data.url) {
          throw new Error('No URL in response');
        }
        newUrl = data.url;
        newUrlValue.textContent = newUrl;
        newUrlCopyBtn.disabled = false;
        downloadBtn.disabled = false;
        
        var days = typeof data.expiresIn === 'number' ?
          Math.round(data.expiresIn / 86400) :
          0;
        var label = 'Resigned ✓';
        if (days > 0) {
          label += ' · expires in ' + days + ' day' + (days === 1 ? '' : 's');
        }
        setProgress(100, label);
        resigning = false;
      })
      .catch(function(e) {
        setProgress(0, 'Resign failed: ' + (e && e.message ? e.message : e));
        resignBtn.disabled = false;
        resigning = false;
      });
  }
  
  function download() {
    if (!newUrl) {
      return;
    }
    window.open(newUrl, '_blank', 'noopener,noreferrer');
  }
  
  // Wire up
  resignBtn.addEventListener('click', resign);
  downloadBtn.addEventListener('click', download);
  newUrlCopyBtn.addEventListener('click', function() {
    copyText(newUrlValue.textContent).then(function(ok) {
      flash(newUrlCopyBtn, ok);
    });
  });
  
  // Input change invalidates the shown New URL — client.js also clears
  // window.b2Parsed and disables Resign.
  inputEl.addEventListener('input', clearNewUrl);
  
  // Initial state
  clearNewUrl();
})();
