# ☁️ Cloud Deployment Guide (Issue #9: Render & Vercel)

This guide covers deploying the **Simple Chat Application** over **HTTPS + Secure WebSockets (`wss://`)** for real-time multi-network testing (e.g., Laptop on Wi-Fi + Phone on 4G/5G Hotspot).

---

## Architecture Overview

- **Backend (`server/` on Render):** Node.js + Express + Socket.IO server exposing `wss://` WebSockets, `/health` monitoring, configurable CORS (`CLIENT_ORIGIN`), and Gemini AI (`GEMINI_API_KEY`).
- **Frontend (`client/` on Vercel — or served directly by Render):** Standalone Vanilla HTML/CSS/JS frontend with bundled Socket.IO client (`client/vendor/socket.io.min.js`) and build-time backend URL injection (`VITE_SERVER_URL`).

---

## Step 1: Deploy Backend to Render (`wss://`)

1. Sign in to [Render](https://render.com/) with your GitHub account.
2. Click **New +** → **Blueprint** (recommended, uses `render.yaml`) **or** **Web Service**:
   - Select repository: `pedigree-pp/Simple_Chat_Application`
   - Branch: `main`
   - **Root Directory:** `server`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/health`
3. Add **Environment Variables** in Render:
   - `GEMINI_API_KEY` = *(your Google Gemini API key)*
   - `CLIENT_ORIGIN` = `*` *(after Step 2, tighten this to your Vercel URL, e.g. `https://simple-chat-application.vercel.app`)*
4. Click **Deploy Web Service**.
5. Once live, verify your backend health endpoint:
   ```text
   https://<your-render-service>.onrender.com/health
   ```
   Expected JSON response:
   ```json
   { "status": "ok", "uptime": 12, "activeUsers": 0, "activeGroups": 0, "aiConfigured": true }
   ```

> **Note:** Because Express serves `../client`, visiting `https://<your-render-service>.onrender.com` directly also works as a full-stack HTTPS/WSS app!

---

## Step 2: Deploy Frontend to Vercel (`https://`)

1. Sign in to [Vercel](https://vercel.com/) with your GitHub account.
2. Click **Add New…** → **Project** and import `pedigree-pp/Simple_Chat_Application`.
3. Vercel automatically detects `vercel.json`:
   - **Build Command:** `node scripts/build-client.mjs`
   - **Output Directory:** `client`
4. Add **Environment Variable** in Vercel:
   - `VITE_SERVER_URL` = `https://<your-render-service>.onrender.com` *(no trailing slash)*
5. Click **Deploy**.
6. *(Recommended Security)* Go back to **Render → Environment** and update:
   - `CLIENT_ORIGIN` = `https://<your-vercel-app>.vercel.app`
   and let Render redeploy so CORS only allows your Vercel frontend origin.

---

## Step 3: Multi-Network Evaluation Demo Checklist

To fulfill the **Issue #9** evaluation criteria:
1. **Device 1 (Laptop on Wi-Fi):** Open `https://<your-vercel-app>.vercel.app` and log in as `Alice`.
2. **Device 2 (Phone on 4G/5G Mobile Data / Hotspot):** Open the same URL and log in as `Bob`.
3. Verify in Browser DevTools → **Network** → **WS** tab that the connection uses **`wss://`** (HTTP 101 Switching Protocols).
4. Test all features across the two distinct networks:
   - Live Online Directory update
   - 1-on-1 Private Messaging + Typing Indicator (`Alice is typing...`)
   - Public Group Creation, Opt-in Join & Group Messaging
   - `@ai <prompt>` Gemini AI Assistant
   - Inline Image & File Sharing (< 5 MB)
