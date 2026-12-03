# Biometric / Fingerprint Device Integration (`DEVICE.md`)

Fitness Freaks Portal includes a dormant biometric device integration layer that stays completely hidden (all routes return `404`) until enabled in the Developer Console (`/_dev`).

## How to Enable

1. Open `/_dev` and unlock with `DEV_PASSCODE`.
2. Turn on **Enable Attendance & Biometric device layer** (`feature_attendance`).
3. Click **Generate new device API key** and copy the key shown once.

## Endpoints

All `/api/device/*` endpoints require header:
```
X-API-Key: <your_device_api_key>
```

### 1. Upload Punches
`POST /api/device/punches`

Request body:
```json
{
  "punches": [
    { "device_user_id": "101", "timestamp": "2026-12-02T09:15:00+05:00" }
  ]
}
```
Response:
```json
{ "ok": true, "data": { "inserted": 1, "matched": 1, "unmatched": 0 } }
```
- Duplicate `(device_user_id, punched_at)` pairs are ignored idempotently.
- Unmatched `device_user_id` values appear in `/_dev` so staff can link them to a member.

### 2. Sync Allowed / Lock Status
`GET /api/device/sync`

Response:
```json
{
  "ok": true,
  "data": {
    "lockEnabled": true,
    "graceDays": 5,
    "members": [
      {
        "member_id": "...",
        "member_code": "FF-0001",
        "device_user_id": "101",
        "allowed": true,
        "reason": "ok"
      }
    ]
  }
}
```
- When `lockEnabled` is `false`, all active members return `allowed: true`.
- Frozen or inactive members return `allowed: false` (`"frozen"` or `"inactive"`).
- When `lockEnabled` is `true`, active members with overdue days strictly greater than `graceDays` return `allowed: false` (`"overdue"`).

## ZKTeco Local Bridge Notes

Because a cloud Vercel server cannot connect directly to a LAN ZKTeco device inside the gym, run a tiny local script on the reception PC (or Raspberry Pi) every 60 seconds:
1. Read new attendance logs from the ZKTeco IP (`192.168.1.x:4370`).
2. `POST` them to `https://<your-domain>/api/device/punches` with `X-API-Key`.
3. Every 5 minutes, fetch `GET https://<your-domain>/api/device/sync` and disable/enable `device_user_id` access on the device accordingly.
