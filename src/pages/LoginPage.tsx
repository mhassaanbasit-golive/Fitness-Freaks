import React, { useState } from 'react';
import { Eye, EyeSlash, LockSimple } from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import { type AuthUserClient } from '../components/PortalContext';
import { Button } from '../components/ui/Button';
import { EmberOrb } from '../motion/EmberOrb';
import { EqualizerBars } from '../motion/EqualizerBars';
import { SplitHeadline } from '../motion/SplitHeadline';

interface LoginPageProps {
  onLoginSuccess: (user: AuthUserClient) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [pendingUser, setPendingUser] = useState<AuthUserClient | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUserClient }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (res.user.must_change_password === 1) {
        setPendingUser(res.user);
      } else {
        onLoginSuccess(res.user);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleForceChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUserClient }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      });
      onLoginSuccess(res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-dvh bg-[#050505] text-[#F4F4F0] overflow-hidden flex flex-col justify-between px-4 sm:px-12 py-5 sm:py-12">
      {/* Equalizer bars anchored to bottom edge */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-0 opacity-80 sm:opacity-90 px-2 sm:px-6">
        <EqualizerBars count={48} height={180} />
      </div>

      {/* Top location bar */}
      <header className="relative z-10 flex items-center justify-between text-[13px] sm:text-[14px] text-[#A8A8A2]">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-full bg-[#1A1A1A] border border-white/10 flex items-center justify-center">
            <span className="font-display text-[13px] font-extrabold text-[#E6FF3F]">FF</span>
          </div>
          <span>DHA EME Sector, Lahore</span>
        </div>
        <span className="hidden sm:inline">Boys Section</span>
      </header>

      {/* Main split composition */}
      <div className="relative z-10 my-auto py-4 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-10 lg:gap-8 items-center max-w-[1360px] w-full mx-auto">
        <div className="lg:col-span-7 space-y-4 sm:space-y-6">
          <SplitHeadline
            as="h1"
            className="metal-text text-[36px] sm:text-[64px] lg:text-[78px] font-extrabold uppercase tracking-[-0.03em] leading-[0.92]"
          >
            FITNESS
            <br />
            FREAKS
          </SplitHeadline>

          <div className="flex flex-wrap items-end gap-5 pt-1 sm:pt-2">
            <div>
              <div className="hero-num text-[42px] sm:text-[72px] text-[#F4F4F0]">250+</div>
              <p className="text-[14px] sm:text-[15px] text-[#A8A8A2] mt-1">members, one place</p>
            </div>
            <div className="hidden sm:block pl-8">
              <EmberOrb size={180} />
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 flex lg:justify-end">
          <div className="w-full max-w-[400px] rounded-[24px] sm:rounded-[28px] bg-[#121212]/95 backdrop-blur-md border border-white/[0.08] p-5 sm:p-8 shadow-2xl">
            {!pendingUser ? (
              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <h2 className="font-display text-[22px] font-bold text-[#F4F4F0]">Sign in</h2>
                  <p className="mt-1 text-[14px] text-[#A8A8A2]">Staff portal for Mohsin & Haroon.</p>
                </div>

                <div>
                  <label htmlFor="login-user" className="block text-[14px] text-[#A8A8A2] mb-1.5">
                    Username
                  </label>
                  <input
                    id="login-user"
                    type="text"
                    autoComplete="username"
                    autoFocus
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="mohsin or haroon"
                    className="w-full min-h-[48px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-4 text-[15px] text-[#F4F4F0] placeholder:text-[#6F6F6A] focus:border-[#E6FF3F] focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label htmlFor="login-pass" className="block text-[14px] text-[#A8A8A2] mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-pass"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full min-h-[48px] rounded-[12px] bg-[#1A1A1A] border border-white/10 pl-4 pr-12 text-[15px] text-[#F4F4F0] placeholder:text-[#6F6F6A] focus:border-[#E6FF3F] focus:outline-none"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((s) => !s)}
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[#A8A8A2] hover:text-white"
                    >
                      {showPass ? <EyeSlash weight="light" size={20} /> : <Eye weight="light" size={20} />}
                    </button>
                  </div>
                </div>

                {error ? (
                  <p role="alert" className="rounded-xl bg-[#260B08] border border-[#FF3B1F]/40 px-3.5 py-2.5 text-[14px] text-[#FF8A7A]">
                    {error}
                  </p>
                ) : null}

                <Button type="submit" variant="primary" size="lg" magnetic loading={loading} className="w-full">
                  Sign in
                </Button>
              </form>
            ) : (
              <form onSubmit={handleForceChange} className="space-y-5">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-full bg-[#E6FF3F]/15 text-[#E6FF3F] flex items-center justify-center">
                    <LockSimple weight="light" size={20} />
                  </div>
                  <div>
                    <h2 className="font-display text-[20px] font-bold text-[#F4F4F0]">Set a new password</h2>
                    <p className="text-[13px] text-[#A8A8A2]">Required on your first sign-in, {pendingUser.full_name}.</p>
                  </div>
                </div>

                <div>
                  <label htmlFor="new-pass" className="block text-[14px] text-[#A8A8A2] mb-1.5">
                    New password
                  </label>
                  <input
                    id="new-pass"
                    type="password"
                    autoComplete="new-password"
                    autoFocus
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full min-h-[48px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-4 text-[15px] text-[#F4F4F0] placeholder:text-[#6F6F6A] focus:border-[#E6FF3F] focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label htmlFor="confirm-pass" className="block text-[14px] text-[#A8A8A2] mb-1.5">
                    Confirm password
                  </label>
                  <input
                    id="confirm-pass"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Type it again"
                    className="w-full min-h-[48px] rounded-[12px] bg-[#1A1A1A] border border-white/10 px-4 text-[15px] text-[#F4F4F0] placeholder:text-[#6F6F6A] focus:border-[#E6FF3F] focus:outline-none"
                    required
                  />
                </div>

                {error ? (
                  <p role="alert" className="rounded-xl bg-[#260B08] border border-[#FF3B1F]/40 px-3.5 py-2.5 text-[14px] text-[#FF8A7A]">
                    {error}
                  </p>
                ) : null}

                <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
                  Save password and continue
                </Button>
              </form>
            )}
          </div>
        </div>
      </div>

      <footer className="relative z-10 w-fit rounded-lg bg-[#050505]/85 px-2.5 py-1 text-[13px] text-[#C8C8C2] backdrop-blur-xs">
        Fitness Freaks · Fee & Member Portal
      </footer>
    </div>
  );
};
