import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Search, Sprout } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

export default function NotFoundPage() {
  const { user } = useAuth();
  const homePath = user
    ? user.role === 'manager'
      ? '/manager'
      : '/farmer'
    : '/login';
  const homeLabel = user
    ? user.role === 'manager'
      ? 'Back to APMC Manager'
      : 'Back to Farmer Portal'
    : 'Back to Sign In';

  return (
    <div className="min-h-screen bg-dot-canvas flex items-center justify-center px-6 py-12 text-[#11140F]">
      <div className="relative z-10 max-w-md w-full glass-card rounded-xl p-8 text-center space-y-5">
        <div className="w-11 h-11 rounded-lg bg-[#0B5D2A] text-white flex items-center justify-center mx-auto">
          <Sprout className="w-5 h-5" strokeWidth={1.75} />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-mono-nums font-semibold uppercase tracking-[0.08em] text-[#0B5D2A]">
            404 · Page Not Found
          </p>
          <h1 className="text-xl font-bold text-[#11140F]">
            We could not find that page
          </h1>
          <p className="text-sm text-[#5A5E64]">
            The AgriChain route you opened does not exist or may have moved.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
          <Link to={homePath} className="btn-primary w-full sm:w-auto px-4">
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
            <span>{homeLabel}</span>
          </Link>
          <Link to="/trace" className="btn-secondary w-full sm:w-auto px-4">
            <Search className="w-4 h-4" strokeWidth={1.75} />
            <span>Trace a Batch</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
