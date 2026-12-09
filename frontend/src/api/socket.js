/* import { io } from "socket.io-client";

const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api/v1";
const configuredSocketUrl = import.meta.env.VITE_SOCKET_URL;

const socketUrl =
  configuredSocketUrl || new URL(apiBaseUrl, window.location.origin).origin;

export const realtimeSocket = io(socketUrl, {
  autoConnect: true,
  withCredentials: true,
  transports: ["websocket", "polling"],
});


 */
import { io } from "socket.io-client";

// 1. Fetch your API Base URL from environment variables
const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api/v1";

// 2. Parse the target socket URL correctly without mixing in window origins
let socketUrl;

if (import.meta.env.VITE_SOCKET_URL) {
  socketUrl = import.meta.env.VITE_SOCKET_URL;
} else {
  try {
    // This safely extracts exactly "https://onrender.com" from your env string
    socketUrl = new URL(apiBaseUrl).origin;
  } catch {
    // Local development fallback
    socketUrl = "http://localhost:5000";
  }
}

// Firefox resolves localhost to ::1 first. Use 127.0.0.1 for a local socket
// URL so it connects to the IPv4 API listener directly.
const resolvedSocketUrl = socketUrl.replace(
  /^http:\/\/localhost(?=[:/]|$)/,
  "http://127.0.0.1",
);

// 3. Initialize the socket connection
export const realtimeSocket = io(resolvedSocketUrl, {
  autoConnect: true,
  withCredentials: true,
  // Start with HTTP polling so Firefox and restrictive proxies can connect
  // during the initial page load, then upgrade to WebSocket when available.
  transports: ["polling", "websocket"],
});

realtimeSocket.on("connect_error", (error) => {
  console.warn("Realtime socket connection failed:", error?.message || error);
});
