import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { SignInButton, useAuth as useClerkAuth, useUser as useClerkUser } from '@clerk/react';
import { useAuth } from '../context/AuthContext.jsx';
import {
  Sprout,
  Search,
  ArrowRight,
  Lock,
  Mail,
  User,
  Loader2,
  ShieldCheck,
} from 'lucide-react';

const HAS_CLERK = Boolean(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);

function ClerkAuthSection({
  agrichainUser,
  selectedRole,
  onSelectRole,
  isSubmitting,
  loginWithClerk,
  onAuthenticated,
  onError,
}) {
  const { isLoaded, isSignedIn, getToken } = useClerkAuth();
  const { user: clerkUser } = useClerkUser();
  const [isSyncing, setIsSyncing] = useState(false);
  const inFlightRef = useRef(false);
  const lastAttemptIdRef = useRef(null);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !clerkUser || agrichainUser || inFlightRef.current) {
      return;
    }
    if (lastAttemptIdRef.current === clerkUser.id) {
      return;
    }

    let cancelled = false;
    inFlightRef.current = true;
    lastAttemptIdRef.current = clerkUser.id;
    setIsSyncing(true);
    onError(null);

    (async () => {
      try {
        const clerkToken = await getToken();
        if (!clerkToken) {
          throw new Error('Could not retrieve Clerk session token.');
        }
        const loggedUser = await loginWithClerk({
          token: clerkToken,
          email: clerkUser.primaryEmailAddress?.emailAddress || null,
          phone: clerkUser.primaryPhoneNumber?.phoneNumber || null,
          name: clerkUser.fullName || clerkUser.firstName || null,
          avatar: clerkUser.imageUrl || null,
          role: selectedRole,
        });
        if (!cancelled) {
          onAuthenticated(loggedUser);
        }
      } catch (err) {
        if (!cancelled) {
          onError(err?.message || 'Unable to complete Clerk sign-in.');
        }
      } finally {
        inFlightRef.current = false;
        if (!cancelled) {
          setIsSyncing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    isLoaded,
    isSignedIn,
    clerkUser,
    agrichainUser,
    selectedRole,
    getToken,
    loginWithClerk,
    onAuthenticated,
    onError,
  ]);

  const busy = isSubmitting || isSyncing;

  return (
    <div className="mt-4 pt-4 border-t border-[#E5E7E7] space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-[#5A5E64]">Join as:</span>
        <div className="inline-flex rounded-md border border-[#E5E7E7] bg-[#F7F8F5] p-0.5">
          {[
            { id: 'farmer', label: 'Farmer' },
            { id: 'manager', label: 'Manager' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={busy}
              onClick={() => onSelectRole(opt.id)}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                selectedRole === opt.id
                  ? 'bg-[#0B5D2A] text-white'
                  : 'text-[#5A5E64] hover:text-[#11140F]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <SignInButton mode="modal">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            lastAttemptIdRef.current = null;
          }}
          className="w-full h-10 rounded-lg border border-[#D5D9D6] bg-[#F7F8F5] hover:border-[#0B5D2A] hover:bg-white text-xs font-semibold text-[#11140F] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {isSyncing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin text-[#0B5D2A]" />
              <span>Completing verification...</span>
            </>
          ) : (
            <>
              <ShieldCheck className="w-4 h-4 text-[#0B5D2A]" strokeWidth={1.75} />
              <span>Continue with Google, Email, or Phone</span>
            </>
          )}
        </button>
      </SignInButton>
    </div>
  );
}

export default function LoginPage() {
  const navigate = useNavigate();
  const { user, login, register, loginWithClerk } = useAuth();

  const [authMode, setAuthMode] = useState('signin'); // 'signin' | 'signup'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('farmer');
  const [searchBatchId, setSearchBatchId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState(null);

  if (user) {
    const target = user.role === 'manager' ? '/manager' : '/farmer';
    return <Navigate to={target} replace />;
  }

  const handleVerify = (e) => {
    e.preventDefault();
    const trimmed = searchBatchId.trim();
    if (!trimmed) return;
    navigate(`/trace/${encodeURIComponent(trimmed)}`);
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (authMode === 'signup') {
      const cleanName = name.trim();
      if (cleanName.length < 2) {
        setFormError('Full name must be at least 2 characters.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setFormError('Please enter a valid email address.');
        return;
      }
      if (!password || password.length < 6) {
        setFormError('Password must be at least 6 characters.');
        return;
      }
    } else if (!cleanEmail || !password) {
      setFormError('Please enter your email address and password.');
      return;
    }

    setFormError(null);
    setIsSubmitting(true);
    try {
      const loggedUser =
        authMode === 'signup'
          ? await register({ name: name.trim(), email: cleanEmail, password, role })
          : await login(cleanEmail, password);
      const target = loggedUser.role === 'manager' ? '/manager' : '/farmer';
      navigate(target);
    } catch (err) {
      setFormError(
        err.message ||
          (authMode === 'signup' ? 'Unable to create account' : 'Invalid email or password')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemoLogin = async (demoRole) => {
    if (isSubmitting) return;
    const demoEmail = demoRole === 'manager' ? 'suresh@apmc.in' : 'ramesh@agrichain.in';
    const demoPassword = 'password123';
    setAuthMode('signin');
    setEmail(demoEmail);
    setPassword(demoPassword);
    setFormError(null);
    setIsSubmitting(true);
    try {
      const loggedUser = await login(demoEmail, demoPassword);
      const target = loggedUser.role === 'manager' ? '/manager' : '/farmer';
      navigate(target);
    } catch (err) {
      setFormError(err.message || 'Demo login failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-white text-[#11140F]">
      {/* ═══ 1. LEFT AUTH & PUBLIC LOOKUP COLUMN ═══ */}
      <section className="lg:col-span-5 bg-white border-r border-[#E5E7E7] flex flex-col justify-between px-6 sm:px-10 lg:px-12 py-8">
        {/* Top Brand Row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0B5D2A] text-white flex items-center justify-center shrink-0">
              <Sprout className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <span className="font-semibold text-base tracking-tight text-[#11140F]">
              AgriChain
            </span>
          </div>
          <span className="text-xs font-mono-nums text-[#5A5E64] bg-[#F4F4EF] border border-[#E5E7E7] rounded-md px-2.5 py-1">
            WH-HUB-01
          </span>
        </div>

        {/* Center Frameless Auth Form */}
        <div className="w-full max-w-[390px] mx-auto my-auto py-6 animate-enter">
          <div className="grid grid-cols-2 bg-[#F4F4EF] border border-[#E5E7E7] p-1 rounded-lg mb-5">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setAuthMode('signin');
                setFormError(null);
              }}
              className={`h-9 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                authMode === 'signin'
                  ? 'bg-[#0B5D2A] text-white'
                  : 'text-[#5A5E64] hover:text-[#11140F]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setAuthMode('signup');
                setFormError(null);
              }}
              className={`h-9 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                authMode === 'signup'
                  ? 'bg-[#0B5D2A] text-white'
                  : 'text-[#5A5E64] hover:text-[#11140F]'
              }`}
            >
              Create Account
            </button>
          </div>

          <h1 className="text-[26px] font-bold text-[#11140F] tracking-tight">
            {authMode === 'signup' ? 'Create AgriChain account' : 'Sign in to workspace'}
          </h1>
          <p className="text-sm text-[#5A5E64] mt-1.5 mb-5">
            Real-time Agricultural Product Storage &amp; Transportation Monitoring
          </p>

          {formError && (
            <div className="mb-4 bg-red-50 border border-red-200 text-red-800 rounded-lg px-3.5 py-2.5 text-xs font-medium">
              {formError}
            </div>
          )}

          <form noValidate onSubmit={handleAuthSubmit} className="space-y-4">
            {authMode === 'signup' && (
              <div>
                <label className="block text-sm font-medium text-[#11140F] mb-1.5">
                  Full name
                </label>
                <div className="relative">
                  <User
                    className="w-4 h-4 text-[#747C6B] absolute left-3 top-3.5 pointer-events-none"
                    strokeWidth={1.75}
                  />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Ramesh Patil"
                    className="w-full h-11 rounded-lg border border-[#D5D9D6] bg-white pl-9 pr-3 text-sm text-[#11140F] placeholder:text-[#8E9490] focus:outline-none focus:border-[#0B5D2A] focus:ring-2 focus:ring-[#0B5D2A]/[0.12]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-[#11140F] mb-1.5">
                Email address
              </label>
              <div className="relative">
                <Mail
                  className="w-4 h-4 text-[#747C6B] absolute left-3 top-3.5 pointer-events-none"
                  strokeWidth={1.75}
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ramesh@agrichain.in"
                  className="w-full h-11 rounded-lg border border-[#D5D9D6] bg-white pl-9 pr-3 text-sm text-[#11140F] placeholder:text-[#8E9490] focus:outline-none focus:border-[#0B5D2A] focus:ring-2 focus:ring-[#0B5D2A]/[0.12]"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#11140F] mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-[#747C6B] absolute left-3 top-3.5 pointer-events-none"
                  strokeWidth={1.75}
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={authMode === 'signup' ? 'Minimum 6 characters' : 'Enter password'}
                  className="w-full h-11 rounded-lg border border-[#D5D9D6] bg-white pl-9 pr-3 text-sm text-[#11140F] placeholder:text-[#8E9490] focus:outline-none focus:border-[#0B5D2A] focus:ring-2 focus:ring-[#0B5D2A]/[0.12]"
                />
              </div>
            </div>

            {authMode === 'signup' && (
              <div>
                <label className="block text-sm font-medium text-[#11140F] mb-1.5">
                  Account role
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'farmer', label: 'Farmer', sub: 'Harvest & booking' },
                    { id: 'manager', label: 'Manager', sub: 'Cold terminal ops' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => setRole(opt.id)}
                      className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        role === opt.id
                          ? 'border-[#0B5D2A] bg-emerald-50 text-[#0B5D2A]'
                          : 'border-[#D5D9D6] bg-white text-[#11140F] hover:border-[#0B5D2A]/50'
                      }`}
                    >
                      <span className="text-xs font-semibold block">{opt.label}</span>
                      <span className="text-[11px] opacity-80 block">{opt.sub}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button type="submit" disabled={isSubmitting} className="btn-primary w-full h-11 rounded-lg text-sm">
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{authMode === 'signup' ? 'Creating account...' : 'Signing in...'}</span>
                </>
              ) : (
                <>
                  <span>
                    {authMode === 'signup' ? 'Create account & enter' : 'Sign in to portal'}
                  </span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                </>
              )}
            </button>
          </form>

          {/* Clerk Google / Email OTP / Phone OTP */}
          {HAS_CLERK && (
            <ClerkAuthSection
              agrichainUser={user}
              selectedRole={role}
              onSelectRole={setRole}
              isSubmitting={isSubmitting}
              loginWithClerk={loginWithClerk}
              onAuthenticated={(loggedUser) => {
                const target = loggedUser?.role === 'manager' ? '/manager' : '/farmer';
                navigate(target, { replace: true });
              }}
              onError={setFormError}
            />
          )}

          {/* Compact Quick Demo Selector */}
          <div className="mt-4 pt-4 border-t border-[#E5E7E7] flex items-center justify-between gap-2">
            <span className="text-xs text-[#5A5E64]">1-click demo login:</span>
            <div className="flex items-center gap-1.5">
              {[
                { role: 'farmer', label: 'Farmer' },
                { role: 'manager', label: 'Manager' },
              ].map((item) => (
                <button
                  key={item.role}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleDemoLogin(item.role)}
                  className="rounded-md border border-[#E5E7E7] bg-[#F7F8F5] hover:border-[#0B5D2A] hover:bg-white px-2.5 py-1 text-xs font-medium text-[#11140F] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom Public Batch Tracker */}
        <div className="border-t border-[#E5E7E7] pt-5">
          <label
            htmlFor="public-batch-track"
            className="text-[13px] font-medium text-[#5A5E64] mb-2 flex items-center gap-1.5"
          >
            <Search className="w-3.5 h-3.5 text-[#5A5E64]" strokeWidth={1.75} />
            <span>Verify a harvest batch (no login required)</span>
          </label>
          <form onSubmit={handleVerify} className="flex items-center gap-2">
            <input
              id="public-batch-track"
              type="text"
              value={searchBatchId}
              onChange={(e) => setSearchBatchId(e.target.value)}
              placeholder="Enter Batch ID (e.g. POM-HUB-2026-0041)"
              className="flex-1 min-w-0 h-11 rounded-lg border border-[#D5D9D6] bg-[#F7F8F5] px-3 text-sm font-mono-nums text-[#11140F] placeholder:font-sans placeholder:text-[#8E9490] focus:bg-white focus:border-[#0B5D2A] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!searchBatchId.trim()}
              className="h-11 px-5 rounded-lg bg-[#11140F] hover:bg-[#0B5D2A] text-white font-medium text-sm inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <span>Track</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </form>
        </div>
      </section>

      {/* ═══ 2. RIGHT PHOTOGRAPHIC EDITORIAL SHOWCASE ═══ */}
      <section className="hidden lg:flex lg:col-span-7 relative bg-[#11140F] overflow-hidden flex-col justify-between p-10 xl:p-14 text-white">
        <img
          src="/images/indian-farmer-grains-bg.jpg"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover opacity-50 pointer-events-none animate-ken-burns"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0C0F0A] via-[#11140F]/65 to-[#11140F]/30 pointer-events-none"
          aria-hidden="true"
        />

        {/* Top Location Tag */}
        <div className="relative z-10 inline-flex items-center gap-2 bg-[#11140F]/65 backdrop-blur-md border border-white/15 rounded-md px-3 py-1.5 text-[13px] text-[#E5E7E7] w-fit">
          <span className="w-1.5 h-1.5 rounded-full bg-[#A8BFB4]" />
          <span>Hubballi–Dharwad APMC Cold Terminal · Karnataka</span>
        </div>

        {/* Bottom Editorial & ColdChain OS Preview Card */}
        <div className="relative z-10 max-w-xl">
          <h2 className="text-3xl xl:text-[38px] font-bold tracking-tight leading-[1.15] text-white">
            Real-time Agricultural Product Storage &amp; Transportation Monitoring
          </h2>
          <p className="text-[15px] text-stone-300 mt-3 leading-relaxed max-w-lg">
            Inspect produce quality with computer vision, monitor zoned cold chambers in real time,
            and track verified reefer dispatches to Karnataka APMC mandis.
          </p>

          {/* Floating ColdChain OS Pipeline Card */}
          <div className="mt-7 bg-[#11140F]/82 backdrop-blur-xl border border-white/15 rounded-xl p-5">
            <div className="flex items-center justify-between pb-3.5 border-b border-white/10">
              <span className="text-sm font-semibold text-white">Cold-Chain Pipeline</span>
              <span className="text-xs font-mono-nums text-[#A8BFB4]">Supported Crops</span>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-4">
              <div>
                <p className="text-xs font-mono-nums text-[#A8BFB4]">01 · AI Vision</p>
                <p className="text-[15px] font-semibold text-white mt-1">Freshness &amp; Grade</p>
                <p className="text-[13px] text-stone-300 mt-1">Real pixel analysis</p>
              </div>
              <div>
                <p className="text-xs font-mono-nums text-[#A8BFB4]">02 · Cold Bays</p>
                <p className="text-[15px] font-semibold text-white mt-1">0°C to 12°C</p>
                <p className="text-[13px] text-stone-300 mt-1">8 Monitored Chambers</p>
              </div>
              <div>
                <p className="text-xs font-mono-nums text-[#A8BFB4]">03 · Transit Trace</p>
                <p className="text-[15px] font-semibold text-white mt-1">Gate Pass &amp; Reefer</p>
                <p className="text-[13px] text-stone-300 mt-1">Public Verification</p>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center gap-4 text-[13px] text-stone-200 font-mono-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm bg-[#DC2626]" />
                <span>Pomegranate 5–7°C</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm bg-[#16A34A]" />
                <span>Grapes 0–2°C</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm bg-[#7C3AED]" />
                <span>Onion 0–2°C</span>
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
