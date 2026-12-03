import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Controls';
import { NotFoundPage } from './NotFoundPage';

export const SetupPage: React.FC<{ onSetupComplete?: () => void }> = ({ onSetupComplete }) => {
  const navigate = useNavigate();
  const [status, setStatus] = useState<'loading' | 'ready' | 'gone'>('loading');
  const [tokenRequired, setTokenRequired] = useState(false);
  const [setupToken, setSetupToken] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [managerPassword, setManagerPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<{ setupRequired: boolean; tokenRequired: boolean }>('/api/auth/setup-status')
      .then((res) => {
        if (!res.setupRequired) {
          setStatus('gone');
          return;
        }
        setTokenRequired(res.tokenRequired);
        setStatus('ready');
      })
      .catch(() => {
        setStatus('gone');
      });
  }, []);

  if (status === 'loading') {
    return (
      <div className="min-h-dvh bg-[#050505] flex items-center justify-center text-[#A8A8A2]">
        Checking setup status...
      </div>
    );
  }

  if (status === 'gone') {
    return <NotFoundPage />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (ownerPassword.length < 8 || managerPassword.length < 8) {
      setError('Both passwords must be at least 8 characters.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          setupToken: tokenRequired ? setupToken : undefined,
          ownerPassword,
          managerPassword,
        }),
      });
      onSetupComplete?.();
      navigate('/login');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#050505] text-[#F4F4F0] flex items-center justify-center p-6">
      <div className="w-full max-w-[440px] rounded-[28px] bg-[#121212] border border-white/[0.08] p-7 sm:p-8 space-y-6">
        <div>
          <h1 className="font-display text-[26px] font-bold">Initial setup</h1>
          <p className="mt-1.5 text-[14px] text-[#A8A8A2]">
            Set passwords for Mohsin (owner) and Haroon (manager). Once saved, this page closes permanently.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {tokenRequired ? (
            <Input
              id="setup-token"
              label="Setup token"
              type="password"
              value={setupToken}
              onChange={(e) => setSetupToken(e.target.value)}
              required
            />
          ) : null}

          <Input
            id="owner-pass"
            label="Mohsin (owner) password"
            type="password"
            placeholder="At least 8 characters"
            value={ownerPassword}
            onChange={(e) => setOwnerPassword(e.target.value)}
            required
          />

          <Input
            id="manager-pass"
            label="Haroon (manager) password"
            type="password"
            placeholder="At least 8 characters"
            value={managerPassword}
            onChange={(e) => setManagerPassword(e.target.value)}
            required
          />

          {error ? <p className="text-[14px] text-[#FF3B1F]">{error}</p> : null}

          <Button type="submit" variant="primary" size="lg" loading={saving} className="w-full">
            Save passwords and go to sign-in
          </Button>
        </form>
      </div>
    </div>
  );
};
