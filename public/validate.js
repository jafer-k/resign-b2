(function (global) {
  'use strict';

  var V4_ALGORITHM = 'AWS4-HMAC-SHA256';
  var CREDENTIAL_TERMINATOR = 'aws4_request';

  var VIRTUAL_HOST_PATTERNS = [
    /^(?<bucket>.+)\.s3[.-](?<region>[a-z0-9-]+)\.amazonaws\.com(?:\.cn)?$/i,
    /^(?<bucket>.+)\.s3\.amazonaws\.com$/i,
    /^(?<bucket>.+)\.s3[.-](?<region>[a-z0-9-]+)\.backblazeb2\.com$/i,
    /^(?<bucket>.+)\.s3[.-](?<region>[a-z0-9-]+)\.wasabisys\.com$/i,
    /^(?<bucket>.+)\.s3[.-](?<region>[a-z0-9-]+)\.scw\.cloud$/i,
    /^(?<bucket>.+)\.s3[.-](?<region>[a-z0-9-]+)\.linodeobjects\.com$/i,
    /^(?<bucket>.+)\.s3[.-](?<region>[a-z0-9-]+)\.idrivee2\.com$/i,
    /^(?<bucket>.+)\.(?<region>[a-z0-9-]+)\.digitaloceanspaces\.com$/i
  ];

  function fail(code, message) {
    var err = new Error(message);
    err.code = code;
    return err;
  }

  function lowerQuery(search) {
    var map = new Map();
    if (!search) return map;
    new URLSearchParams(search).forEach(function (value, key) {
      var k = key.toLowerCase();
      if (!map.has(k)) map.set(k, value);
    });
    return map;
  }

  function decodeSegment(seg) {
    if (seg.indexOf('%') === -1) return seg;
    try { return decodeURIComponent(seg); } catch (e) { return seg; }
  }

  function parseAmzDate(value) {
    if (typeof value !== 'string') return null;
    var m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], s = +m[6];
    var dt = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
    if (isNaN(dt.getTime())) return null;
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 ||
        dt.getUTCDate() !== d || dt.getUTCHours() !== h ||
        dt.getUTCMinutes() !== mi || dt.getUTCSeconds() !== s) return null;
    return dt;
  }

  function parsePositiveInt(value) {
    if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
    var n = parseInt(value, 10);
    return n > 0 && Number.isFinite(n) ? n : null;
  }

  // ── credential ──────────────────────────────────────────────────────
  // Accepts encoded or decoded credential strings. Returns an object with
  // all parts plus a `valid` flag; never throws.
  function splitCredentialString(value) {
    if (typeof value !== 'string' || !value) return null;

    var decoded = value;
    if (decoded.indexOf('%') !== -1) {
      try { decoded = decodeURIComponent(decoded); } catch (e) { /* keep as-is */ }
    }

    var parts = decoded.split('/');
    if (parts.length !== 5) {
      return {
        input: value,
        decoded: decoded,
        accessKeyId: null,
        date: null,
        region: null,
        service: null,
        terminator: null,
        valid: false
      };
    }

    var accessKeyId = parts[0] || null;
    var date        = parts[1] || null;
    var region      = parts[2] || null;
    var service     = parts[3] || null;
    var terminator  = parts[4] || null;

    return {
      input: value,
      decoded: decoded,
      accessKeyId: accessKeyId,
      date: date,
      region: region,
      service: service,
      terminator: terminator,
      valid: !!accessKeyId
        && /^\d{8}$/.test(date || '')
        && !!region
        && !!service
        && terminator === CREDENTIAL_TERMINATOR
    };
  }

  // Public — accepts a URL (string or URL object) or a raw credential string.
  function extractCredential(input) {
    if (input == null) return null;

    // A string without a scheme is treated as a raw credential.
    if (typeof input === 'string' && input.indexOf('://') === -1) {
      return splitCredentialString(input);
    }

    var u;
    try {
      u = input instanceof URL ? input : new URL(String(input));
    } catch (e) {
      if (typeof input === 'string') return splitCredentialString(input);
      return null;
    }

    var q = lowerQuery(u.search);
    var raw = q.get('x-amz-credential');
    if (!raw) return null;
    return splitCredentialString(raw);
  }

  // ── host / path resolution ──────────────────────────────────────────
  function isPathStyleHost(host) {
    if (/^s3[.-][a-z0-9]/.test(host)) return true;
    if (/^[a-z0-9-]+\.digitaloceanspaces\.com$/.test(host)) return true;
    if (/^[a-z0-9-]+\.r2\.cloudflarestorage\.com$/.test(host)) return true;
    return false;
  }

  function matchVirtualHost(host, key, allowFallback) {
    for (var i = 0; i < VIRTUAL_HOST_PATTERNS.length; i++) {
      var m = VIRTUAL_HOST_PATTERNS[i].exec(host);
      if (m && m.groups && m.groups.bucket) {
        return { bucket: m.groups.bucket, object: key, style: 'virtual' };
      }
    }
    if (allowFallback) {
      var dot = host.indexOf('.');
      if (dot > 0) {
        return { bucket: host.slice(0, dot), object: key, style: 'virtual' };
      }
    }
    return null;
  }

  function resolveBucketAndObject(u, opts) {
    var host = u.hostname.toLowerCase();
    var path = u.pathname || '/';
    var stripped = path.charAt(0) === '/' ? path.slice(1) : path;
    var segs = stripped === '' ? [] : stripped.split('/').map(decodeSegment);
    var key = segs.join('/');

    if (opts.bucket) {
      return { bucket: String(opts.bucket), object: key, style: 'explicit' };
    }

    var style = opts.style || 'auto';

    if (style === 'path') {
      return { bucket: segs[0] || '', object: segs.slice(1).join('/'), style: 'path' };
    }
    if (style === 'virtual') {
      return matchVirtualHost(host, key, true) ||
             { bucket: host, object: key, style: 'virtual' };
    }

    if (isPathStyleHost(host)) {
      return { bucket: segs[0] || '', object: segs.slice(1).join('/'), style: 'path' };
    }

    var virtual = matchVirtualHost(host, key, false);
    if (virtual) return virtual;

    if (segs.length >= 2) {
      return { bucket: segs[0], object: segs.slice(1).join('/'), style: 'path' };
    }
    return matchVirtualHost(host, key, true) ||
           { bucket: host, object: key, style: 'virtual' };
  }

  // ── main parser ─────────────────────────────────────────────────────
  function parsePresignedUrl(input, options) {
    var opts = options || {};
    var u;
    try {
      u = input instanceof URL ? input : new URL(String(input));
    } catch (e) {
      throw fail('INVALID_URL', 'Not a valid URL: ' + (e && e.message ? e.message : e));
    }

    var q = lowerQuery(u.search);
    var resolved = resolveBucketAndObject(u, opts);
    var bucket = resolved.bucket;
    var object = resolved.object;

    var alg        = q.get('x-amz-algorithm');
    var v4sig      = q.get('x-amz-signature');
    var v4date     = q.get('x-amz-date');
    var v4expires  = q.get('x-amz-expires');
    var credential = q.get('x-amz-credential');

    var v2sig      = q.get('signature');
    var v2expires  = q.get('expires');
    var v2key      = q.get('awsaccesskeyid');

    var isV4 = !!v4sig || (!!alg && String(alg).toUpperCase() === V4_ALGORITHM);

    if (isV4) {
      if (alg && String(alg).toUpperCase() !== V4_ALGORITHM) {
        throw fail('UNSUPPORTED_ALGORITHM', 'Unsupported X-Amz-Algorithm: ' + alg);
      }
      if (!v4sig)      throw fail('MISSING_SIGNATURE',  'Missing X-Amz-Signature');
      if (!v4date)     throw fail('MISSING_DATE',       'Missing X-Amz-Date');
      if (!v4expires)  throw fail('MISSING_EXPIRES',    'Missing X-Amz-Expires');
      if (!credential) throw fail('MISSING_CREDENTIAL', 'Missing X-Amz-Credential');

      var signed = parseAmzDate(v4date);
      if (!signed) throw fail('INVALID_DATE', 'Invalid X-Amz-Date: ' + v4date);

      var expiresIn = parsePositiveInt(v4expires);
      if (expiresIn === null) {
        throw fail('INVALID_EXPIRES', 'Invalid X-Amz-Expires: ' + v4expires);
      }

      var cred = splitCredentialString(credential);
      if (!cred || !cred.valid) {
        throw fail('INVALID_CREDENTIAL', 'Invalid X-Amz-Credential: ' + credential);
      }

      // Spec: credential scope date must equal the YYYYMMDD prefix of X-Amz-Date.
      var datePart = String(v4date).slice(0, 8);
      if (cred.date !== datePart) {
        throw fail('CREDENTIAL_DATE_MISMATCH',
          'X-Amz-Credential date (' + cred.date +
          ') does not match X-Amz-Date (' + v4date + ')');
      }

      var expire = new Date(signed.getTime() + expiresIn * 1000);

      return {
        bucket: bucket,
        object: object,
        dateSigned: signed,
        dateExpire: expire,
        dateSignedISO: signed.toISOString(),
        dateExpireISO: expire.toISOString(),
        version: 4,
        algorithm: V4_ALGORITHM,
        expiresIn: expiresIn,
        accessKeyId: cred.accessKeyId,
        region: cred.region,
        service: cred.service,
        credential: cred,
        credentialDate: cred.date,
        credentialRaw: credential,
        signedHeaders: q.get('x-amz-signedheaders') || null,
        signature: v4sig,
        url: u.href
      };
    }

    if (v2sig && v2expires) {
      var expiresAt = parsePositiveInt(v2expires);
      if (expiresAt === null) {
        throw fail('INVALID_EXPIRES', 'Invalid Expires: ' + v2expires);
      }
      var expire2 = new Date(expiresAt * 1000);
      if (isNaN(expire2.getTime())) {
        throw fail('INVALID_EXPIRES', 'Invalid Expires: ' + v2expires);
      }

      return {
        bucket: bucket,
        object: object,
        dateSigned: null,
        dateExpire: expire2,
        dateSignedISO: null,
        dateExpireISO: expire2.toISOString(),
        version: 2,
        algorithm: 'AWS',
        expiresIn: null,
        accessKeyId: v2key || null,
        region: null,
        service: 's3',
        credential: null,
        credentialDate: null,
        credentialRaw: null,
        signedHeaders: null,
        signature: v2sig,
        url: u.href
      };
    }

    throw fail('NOT_PRESIGNED',
      'URL is not a presigned S3 URL (missing X-Amz-Signature or Signature+Expires)');
  }

  function isPresignedUrl(input) {
    try { parsePresignedUrl(input); return true; } catch (e) { return false; }
  }

  function isExpired(result, now) {
    if (!result || !(result.dateExpire instanceof Date)) return false;
    var t = now instanceof Date ? now.getTime()
          : now == null ? Date.now()
          : Number(now);
    return result.dateExpire.getTime() <= t;
  }

  global.PresignedUrl = {
    parse: parsePresignedUrl,
    extractCredential: extractCredential,
    isPresigned: isPresignedUrl,
    isExpired: isExpired
  };
})(typeof globalThis !== 'undefined' ? globalThis
  : typeof window !== 'undefined' ? window
  : typeof self !== 'undefined' ? self
  : this);
