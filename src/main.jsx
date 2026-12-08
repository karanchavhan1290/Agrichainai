import React, { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import { ClerkProvider, useAuth as useClerkAuth, useClerk } from '@clerk/react';
import App from './App.jsx';
import { SmoothScrollProvider } from './providers/SmoothScrollProvider.jsx';
import { setClerkSignOutHandler } from './lib/clerkBridge.js';
import './index.css';

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

function ClerkLogoutBridge() {
  const { isSignedIn } = useClerkAuth();
  const { signOut } = useClerk();
  const stateRef = useRef({ isSignedIn: false, signOut: null });
  stateRef.current = { isSignedIn: Boolean(isSignedIn), signOut };

  useEffect(() => {
    setClerkSignOutHandler(async () => {
      if (stateRef.current.isSignedIn && typeof stateRef.current.signOut === 'function') {
        await stateRef.current.signOut();
      }
    });
    return () => setClerkSignOutHandler(null);
  }, []);

  return null;
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <SmoothScrollProvider>
      {PUBLISHABLE_KEY ? (
        <ClerkProvider publishableKey={PUBLISHABLE_KEY} afterSignOutUrl="/login">
          <ClerkLogoutBridge />
          <App />
        </ClerkProvider>
      ) : (
        <App />
      )}
    </SmoothScrollProvider>
  </React.StrictMode>
);
