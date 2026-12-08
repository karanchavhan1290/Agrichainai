import React, { useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sprout,
  LogOut,
  LogIn,
  Search,
  Menu,
  X,
  LayoutDashboard,
  Warehouse,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

function getDefaultHeaderMeta(pathname, role) {
  if (pathname.startsWith('/farmer')) {
    return {
      title: 'Farmer Portal',
      subtitle: 'Harvest inspection & cold storage reservation',
    };
  }
  if (pathname.startsWith('/manager')) {
    return {
      title: 'APMC Manager Operations',
      subtitle: 'Intake grading, cold chambers & mandi dispatch',
    };
  }
  if (pathname.startsWith('/trace')) {
    return {
      title: 'Batch Verification Passport',
      subtitle: 'Public cold-chain & transit tracking',
    };
  }
  if (role === 'manager') return { title: 'APMC Manager', subtitle: '' };
  return { title: 'Farmer Portal', subtitle: '' };
}

function getFallbackWorkspaceNav(role) {
  if (role === 'farmer') {
    return [{ to: '/farmer', label: 'Farmer Portal', icon: LayoutDashboard }];
  }
  if (role === 'manager') {
    return [{ to: '/manager', label: 'APMC Manager', icon: Warehouse }];
  }
  return [];
}

export default function Layout({
  children,
  title,
  subtitle,
  sidebarItems,
  activeSidebarKey,
  onSelectSidebarKey,
  sidebarWidget,
  headerActions,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const defaults = getDefaultHeaderMeta(location.pathname, user?.role);
  const resolvedTitle = title || defaults.title;
  const resolvedSubtitle = subtitle !== undefined ? subtitle : defaults.subtitle;
  const fallbackLinks = getFallbackWorkspaceNav(user?.role);
  const homePath = user
    ? user.role === 'manager'
      ? '/manager'
      : '/farmer'
    : '/login';

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    await logout();
    navigate('/login');
  };

  const renderSidebarBody = (onItemClick) => (
    <>
      {/* 1. Brand Header */}
      <div className="h-[60px] px-5 flex items-center gap-2.5 border-b border-white/[0.08] shrink-0">
        <Link
          to={homePath}
          onClick={onItemClick}
          className="flex items-center gap-2.5 min-w-0 flex-1"
        >
          <div className="w-7 h-7 rounded-lg bg-[#0B5D2A] flex items-center justify-center shrink-0">
            <Sprout className="w-4 h-4 text-white" strokeWidth={1.75} />
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-white truncate">
            AgriChain
          </span>
        </Link>
        <span className="text-xs font-mono-nums text-[#A8BFB4]/80 ml-auto shrink-0">
          WH-HUB-01
        </span>
      </div>

      {/* 2. Main Navigation */}
      <div className="flex-1 px-3.5 py-4 space-y-1 overflow-y-auto">
        <p className="px-3 pb-1.5 text-xs font-medium text-[#A8BFB4]/55">
          Operations
        </p>

        {Array.isArray(sidebarItems) && sidebarItems.length > 0 ? (
          sidebarItems.map((item) => {
            const Icon = item.icon || LayoutDashboard;
            const isActive = activeSidebarKey === item.key;
            return (
              <button
                key={item.key}
                type="button"
                disabled={Boolean(item.disabled)}
                onClick={() => {
                  if (onSelectSidebarKey) onSelectSidebarKey(item.key);
                  if (onItemClick) onItemClick();
                }}
                className={`w-full text-left px-3 py-2.5 text-[14px] rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  isActive
                    ? 'bg-[#0B5D2A]/85 text-white font-medium border border-[#34D399]/25'
                    : 'text-[#9EB0A4] hover:text-white hover:bg-white/5 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge !== null && (
                  <span className="px-2 py-0.5 rounded-md bg-white/10 text-xs font-mono-nums text-stone-200 shrink-0">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })
        ) : (
          fallbackLinks.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={onItemClick}
                className={`px-3 py-2.5 text-[14px] rounded-lg flex items-center justify-between gap-2 transition-colors ${
                  isActive
                    ? 'bg-[#0B5D2A]/85 text-white font-medium border border-[#34D399]/25'
                    : 'text-[#9EB0A4] hover:text-white hover:bg-white/5 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{item.label}</span>
                </span>
              </Link>
            );
          })
        )}

        <div className="my-3 border-t border-white/[0.08]" />

        <Link
          to="/trace"
          onClick={onItemClick}
          className={`px-3 py-2.5 text-[14px] rounded-lg flex items-center justify-between gap-2 transition-colors ${
            location.pathname.startsWith('/trace')
              ? 'bg-[#0B5D2A]/85 text-white font-medium border border-[#34D399]/25'
              : 'text-[#9EB0A4] hover:text-white hover:bg-white/5 border border-transparent'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Search className="w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
            <span>Track Batch</span>
          </span>
        </Link>
      </div>

      {/* 3. Optional Sidebar Widget */}
      {sidebarWidget && <div className="px-3.5 pb-3">{sidebarWidget}</div>}

      {/* 4. Anchored User Footer */}
      <div className="p-3.5 border-t border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#0B5D2A]/40 border border-[#A8BFB4]/25 text-[#A8BFB4] text-xs font-semibold flex items-center justify-center shrink-0">
            {(user?.name || 'U').charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-white truncate">{user?.name}</p>
            <p className="text-xs text-stone-400 capitalize truncate">{user?.role}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          title="Sign out"
          aria-label="Sign out"
          className="p-1.5 rounded-md text-stone-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>
    </>
  );

  // Anonymous Shell (e.g., Public /trace without login)
  if (!user) {
    return (
      <div className="min-h-screen flex flex-col bg-dot-canvas text-[#11140F]">
        <header className="sticky top-0 z-20 h-[60px] glass-dark border-b border-white/10 text-white px-6 flex items-center justify-between gap-4">
          <Link to="/login" className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#0B5D2A] border border-white/15 flex items-center justify-center shrink-0">
              <Sprout className="w-4 h-4 text-white" strokeWidth={1.75} />
            </div>
            <span className="text-[15px] font-semibold text-white">
              AgriChain · APMC Batch Verification
            </span>
          </Link>

          <Link to="/login" className="btn-primary h-9 px-3.5 text-sm">
            <LogIn className="w-4 h-4" strokeWidth={1.75} />
            <span>Sign In</span>
          </Link>
        </header>

        <main className="relative z-10 flex-1 px-6 py-6 max-w-[1360px] w-full mx-auto">
          {children ? children : <Outlet />}
        </main>

        <footer className="relative z-10 border-t border-white/10 glass-dark px-6 py-3 text-xs text-[#B8C7BC] flex flex-wrap items-center justify-between gap-2">
          <span>Real-time Agricultural Product Storage and Transportation Monitoring System</span>
          <span>Hubballi–Dharwad APMC · Pomegranate, Onion &amp; Grapes</span>
        </footer>
      </div>
    );
  }

  // Authenticated Wolfpixel Docked Sidebar Shell
  return (
    <div className="min-h-screen flex bg-dot-canvas text-[#11140F]">
      {/* Docked Full-Height Desktop Sidebar (264px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[264px] lg:fixed lg:inset-y-0 lg:left-0 glass-dark text-white border-r border-white/10 z-30">
        {renderSidebarBody()}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/25 z-40 lg:hidden"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 320 }}
              className="fixed inset-y-0 left-0 w-[260px] glass-dark text-white border-r border-white/10 z-50 flex flex-col lg:hidden"
            >
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="absolute top-3.5 right-3 p-1.5 rounded-md text-stone-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
              {renderSidebarBody(() => setMobileMenuOpen(false))}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Right Workspace Column */}
      <div className="relative z-10 flex-1 flex flex-col lg:pl-[264px] min-w-0">
        {/* Sleek Dark Frosted Top Bar */}
        <header className="sticky top-0 z-20 h-[60px] glass-dark border-b border-white/10 text-white px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-1.5 rounded-lg text-[#B8C7BC] hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <Menu className="w-5 h-5" strokeWidth={1.75} />
            </button>
            <span className="text-[15px] font-semibold text-white truncate">
              {resolvedTitle}
            </span>
            {resolvedSubtitle && (
              <span className="hidden sm:inline text-[13px] text-[#B8C7BC] truncate">
                {resolvedSubtitle}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {headerActions}
            <span className="hidden md:inline-flex text-xs text-[#B8C7BC] bg-white/[0.06] border border-white/15 rounded-md px-2.5 py-1 font-mono-nums">
              Hubballi APMC · WH-HUB-01
            </span>
          </div>
        </header>

        {/* Main Content */}
        <main className="relative z-10 flex-1 px-6 py-6 max-w-[1360px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              {children ? children : <Outlet />}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Dark Frosted Footer */}
        <footer className="relative z-10 border-t border-white/10 glass-dark px-6 py-3 text-xs text-[#B8C7BC] flex flex-wrap items-center justify-between gap-2">
          <span>Real-time Agricultural Product Storage and Transportation Monitoring System</span>
          <span>Hubballi–Dharwad APMC · Pomegranate, Onion &amp; Grapes</span>
        </footer>
      </div>
    </div>
  );
}
