# resign-b2

Inspect, validate, and resign Backblaze B2 presigned URLs.

## Features

- **Load** — fills the input with a sample presigned B2 URL.
- **Validate** — parses the URL client-side and shows every extracted parameter: bucket, object, region, service, key ID, version, algorithm, signed date, expiry, signature. The header badge flips to `valid` or `expired`.
- **Copy** — one-tap copy of any parameter.
- **Resign** — enabled for expired URLs. Calls `/api/resign` to mint a fresh 7-day presigned URL for the same object, signed with your B2 key.
- **Download** — opens the newly signed URL in a new tab.

## File map

| File | Role |
|---|---|
| `index.html` | Markup |
| `index.css` | Styles |
| `validate.js` | Browser-side presigned URL parser (`window.PresignedUrl`) |
| `client.js` | Wires Load + Validate + parameter display |
| `resignClient.js` | Wires Resign + Download + copy-new-URL |
| `api/resign.js` | Vercel serverless function — signs fresh URLs with B2 credentials |

## Setup on Vercel

1. Push the repo to GitHub.
2. Import it in Vercel.
3. Add one environment variable under **Settings → Environment Variables**:

   | Name | Value |
   |---|---|
   | `B2_APP_KEYS` | JSON map of bucket → B2 application key |

   Example:

   ```
   B2_APP_KEYS={"AMAN-ONE":"gggggg","KULEX-ONE":"ghjgssgk","AMAN-TWO":"43gjj"}
   ```

   Bucket lookup is case-insensitive. The app key is the **secret** half of a B2 application key with **Read** access to the bucket.

4. Deploy.

No other environment variables are needed. The key ID used for signing is extracted from the URL's `X-Amz-Credential` during Validate, so it never has to be configured separately.

## How resign works

1. Paste a presigned URL, press **Validate**. It parses the URL; if the expiry is in the past the **Resign** button enables.
2. Press **Resign**. The client sends the extracted `key`, `b2_bucket`, `b2_region`, `b2_key_id`, and `b2_endpoint` to `/api/resign`.
3. The server looks up `B2_APP_KEYS[bucket]`, signs a fresh `GetObjectCommand` with `(b2_key_id, appKey)` for the same object, and returns the new URL.
4. The **New URL** row fills in, its copy button and the **Download** button enable.
5. Press **Download** to open the fresh URL.

The new URL is signed with the same key ID as the original, so the resign only succeeds if the secret stored in `B2_APP_KEYS` matches that key at B2. If it doesn't, the server returns a signing error and no URL is produced.

## API

`GET /api/resign`

| Query | Required | Source |
|---|---|---|
| `key` | yes | `parsed.object` |
| `b2_bucket` | yes | `parsed.bucket` |
| `b2_key_id` | yes | `parsed.accessKeyId` |
| `b2_endpoint` | yes | derived from `parsed.region` / `parsed.url` |
| `b2_region` | no | `parsed.region` (defaults to `us-east-005`) |
| `json` | no | `1` or `Accept: application/json` returns `{ key, bucket, url, expiresIn }` |

Without `json=1` the endpoint responds with `307` and `Location: <signed URL>`.

## Presigned URL expiry limit

B2's S3 API caps presigned URLs at **7 days** (`604800` seconds). The server signs with that maximum.

## Local development

```bash
npm install
npx vercel dev
```

Set `B2_APP_KEYS` in `.env.local` for local testing:

```
B2_APP_KEYS={"AMAN-ONE":"gggggg"}
```
