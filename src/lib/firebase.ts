import { initializeApp } from "firebase/app";
import { initializeFirestore } from "firebase/firestore";
import { initializeAuth, browserLocalPersistence } from "firebase/auth";
import config from "../../firebase-applet-config.json";

// Initialize Firebase
const app = initializeApp(config);

// Initialize Cloud Firestore and get a reference to the service using long polling to avoid WebSocket timeouts in sandbox environment
const db = initializeFirestore(app, {
  experimentalForceLongPolling: true,
}, config.firestoreDatabaseId || "(default)");

// Initialize Auth with browser local persistence to bypass iframe third-party cookie blocks
const auth = initializeAuth(app, {
  persistence: browserLocalPersistence,
});

// For development context, sometimes we handle connection state
export { app, db, auth };
