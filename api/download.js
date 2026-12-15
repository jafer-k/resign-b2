// api/resign.js
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const SIGNED_TTL = 7 * 24 * 60 * 60;
const CACHE_TTL = 3600;

// Parsed B2_APP_KEYS env var, cached at module scope.
// Format: { "AMAN-ONE": "gggggg", "KULEX-ONE": "ghjgssgk" }
// Normalized to lowercase bucket keys for case-insensitive lookup.
let APP_KEYS = null;

function loadAppKeys() {
  if (APP_KEYS !== null) {
    return APP_KEYS;
  }
  const raw = process.env.B2_APP_KEYS || '{}';
  const out = {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      Object.keys(parsed).forEach((k) => {
        const entry = parsed[k];
        if (typeof entry === 'string' && entry) {
          out[k.toLowerCase()] = entry;
        }
      });
    }
  } catch (e) {
    // Leave out empty — handler will surface a clear error.
  }
  APP_KEYS = out;
  return APP_KEYS;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'GET only' });
  }

  const q = req.query || {};
  const str = (v) => (typeof v === 'string' ? v.trim() : '');

  const key = str(q.key);
  const endpoint = str(q.b2_endpoint);
  const bucket = str(q.b2_bucket);
  const region = str(q.b2_region) || 'us-east-005';
  const keyId = str(q.b2_key_id);

  if (!key) {
    return res.status(400).json({ error: 'key required' });
  }
  if (!endpoint) {
    return res.status(400).json({ error: 'b2_endpoint required' });
  }
  if (!bucket) {
    return res.status(400).json({ error: 'b2_bucket required' });
  }
  if (!keyId) {
    return res.status(400).json({ error: 'b2_key_id required' });
  }

  // Verify B2_APP_KEYS itself parsed — a bad JSON string would otherwise
  // silently look like "bucket not configured".
  const rawEnv = process.env.B2_APP_KEYS || '';
  if (rawEnv) {
    try {
      JSON.parse(rawEnv);
    } catch (e) {
      return res.status(500).json({
        error: 'B2_APP_KEYS env var is not valid JSON: ' + e.message,
      });
    }
  }

  const appKeys = loadAppKeys();
  const appKey = appKeys[bucket.toLowerCase()];
  if (!appKey) {
    return res.status(400).json({
      error:
        'no app key configured for bucket "' + bucket + '" — add it to B2_APP_KEYS',
    });
  }

  let signed;
  try {
    const s3 = new S3Client({endpoint, region, credentials: {accessKeyId: keyId, secretAccessKey: appKey}, forcePathStyle: true});
   // signed = await getSignedUrl(s3, new GetObjectCommand({Bucket: bucket, Key: key}), {expiresIn: SIGNED_TTL});
    signed = await getSignedUrl(s3, new GetObjectCommand({Bucket: bucket, Key: key, ResponseContentDisposition: 'attachment; filename="' + key.split('/').pop() + '"'}), {expiresIn: SIGNED_TTL});
  } catch (e) {
    return res.status(500).json({ error: 'signing failed: ' + e.message });
  }

  const wantsJson = q.json === '1' || String(req.headers.accept || '').includes('application/json');

  if (wantsJson) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ key, bucket, url: signed, expiresIn: SIGNED_TTL });
  }

  res.setHeader('Cache-Control', `public, max-age=${CACHE_TTL}`);
  res.statusCode = 307;
  res.setHeader('Location', signed);
  return res.end();
}
