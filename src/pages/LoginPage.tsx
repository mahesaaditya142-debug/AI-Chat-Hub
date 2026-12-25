import { useState } from 'react';
import type { AuthUser } from '../../shared/types.ts';
import { loginUser, registerUser, requestPasswordReset } from '../lib/api.ts';

interface LoginPageProps {
  onAuthSuccess: (user: AuthUser) => void;
}

type AuthMode = 'signin' | 'signup' | 'forgot';

export function LoginPage({ onAuthSuccess }: LoginPageProps) {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        const res = await loginUser(email, password);
        onAuthSuccess(res.user);
      } else if (mode === 'signup') {
        const res = await registerUser(email, password, displayName);
        onAuthSuccess(res.user);
      } else {
        const res = await requestPasswordReset(email);
        setInfoMsg(res.message);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Authentication request failed.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-3.5rem)] md:min-h-screen flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xs p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-bold text-slate-900">
            {mode === 'signin'
              ? 'Sign in'
              : mode === 'signup'
                ? 'Create account'
                : 'Reset password'}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {mode === 'signin'
              ? "Had an account before? Choose “Create account” with the same email — you'll verify it and pick a new password."
              : mode === 'signup'
                ? 'Create an AI Chat Hub account to save your conversations and preferences.'
                : 'Enter your email address to request account recovery instructions.'}
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {mode === 'signup' && (
            <div className="space-y-1.5">
              <label
                htmlFor="auth-display-name"
                className="block text-sm font-medium text-slate-800"
              >
                Display name
              </label>
              <input
                id="auth-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Alex Morgan"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="auth-email"
              className="block text-sm font-medium text-slate-800"
            >
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
          </div>

          {mode !== 'forgot' && (
            <div className="space-y-1.5">
              <label
                htmlFor="auth-password"
                className="block text-sm font-medium text-slate-800"
              >
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500"
              />
            </div>
          )}

          {errorMsg && (
            <div className="px-3.5 py-2.5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div className="px-3.5 py-2.5 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg">
              {infoMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-violet-600 rounded-lg hover:bg-violet-700 disabled:opacity-60 transition-colors"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'signin'
                ? 'Sign in'
                : mode === 'signup'
                  ? 'Create account'
                  : 'Send recovery instructions'}
          </button>
        </form>

        <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
          {mode !== 'signup' ? (
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="font-medium text-violet-700 hover:underline"
            >
              Create account
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="font-medium text-violet-700 hover:underline"
            >
              Back to Sign in
            </button>
          )}

          {mode !== 'forgot' ? (
            <button
              type="button"
              onClick={() => {
                setMode('forgot');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="font-medium text-slate-600 hover:text-slate-900 hover:underline"
            >
              Forgot password?
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="font-medium text-slate-600 hover:text-slate-900 hover:underline"
            >
              Sign in instead
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
