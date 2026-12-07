// ==============================================================================
// ISSUE #9: RUNTIME BACKEND SERVER CONFIGURATION
// ==============================================================================
// Leave SERVER_URL empty ('') when serving frontend & backend from the same
// host (local development or single-service Render deployment).
// When deploying frontend separately on Vercel, vercel.json automatically
// injects your Render backend URL from VITE_SERVER_URL / SERVER_URL.
window.APP_CONFIG = {
  SERVER_URL: ''
};
