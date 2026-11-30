import { useEffect, useRef, useState } from 'react';
import { useSignIn } from '@clerk/expo';
import { finishRecovery, requestRecovery, verifyRecovery } from './password-recovery';
import { recoveryMessage } from './flow-errors';

export function usePasswordRecovery(onActivated: () => void) {
  const { signIn } = useSignIn();
  const [phase, setPhase] = useState<'email' | 'code' | 'password'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryAt, setRetryAt] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!retryAt || phase !== 'code') return;
    const interval = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [retryAt, phase]);
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try { await action(); }
    catch (e) { if (mounted.current) setError(recoveryMessage(e)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  const begin = () => run(async () => {
    if (!email.trim().includes('@')) throw new Error('Enter your email address.');
    await requestRecovery(signIn, email);
    setCode('');
    setRetryAt(Date.now() + 60_000);
    setClock(Date.now());
    setPhase('code');
  });
  const verify = () => run(async () => {
    if (!/^[0-9]{6}$/.test(code.trim())) throw new Error('Enter the six-digit code.');
    await verifyRecovery(signIn, code);
    setPhase('password');
  });
  const complete = () => run(async () => {
    if (password.length < 15) throw new Error('Use at least 15 characters for your new password.');
    if (password !== confirmation) throw new Error('The passwords do not match.');
    await finishRecovery(signIn, password, () => {
      setCode(''); setPassword(''); setConfirmation(''); setPhase('email');
      onActivated();
    });
  });
  const resend = () => { if (Date.now() >= retryAt && phase === 'code') return begin(); return Promise.resolve(); };
  const reset = () => { if (!lock.current) { setPhase('email'); setCode(''); setPassword(''); setConfirmation(''); setError(null); } };
  return { phase, email, setEmail, code, setCode, password, setPassword, confirmation, setConfirmation,
    busy, error, begin, verify, complete, resend, reset, resendSeconds: Math.max(0, Math.ceil((retryAt - clock) / 1000)) };
}
