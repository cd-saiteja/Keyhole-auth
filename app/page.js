'use client';
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { startAuthentication } from '@simplewebauthn/browser';
import { api } from '../lib/api';
import Shell from '../components/Shell';

function Otp({ value, onChange }) {
  const refs = useRef([]);
  const digits = value.padEnd(6, ' ').split('');
  const change = (i, v) => {
    const d = v.replace(/\D/g, '').slice(-1);
    const arr = digits.map((x) => x.trim()); arr[i] = d; onChange(arr.join(''));
    if (d && i < 5) refs.current[i + 1].focus();
  };
  const key = (i, e) => { if (e.key === 'Backspace' && !digits[i].trim() && i > 0) refs.current[i - 1].focus(); };
  const paste = (e) => {
    const t = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (t) { e.preventDefault(); onChange(t); refs.current[Math.min(t.length, 5)].focus(); }
  };
  return (
    <div className="otp" onPaste={paste}>
      {digits.map((d, i) => (
        <input key={i} ref={(el) => (refs.current[i] = el)} value={d.trim()} inputMode="numeric"
          aria-label={`Digit ${i + 1}`} onChange={(e) => change(i, e.target.value)} onKeyDown={(e) => key(i, e)} />
      ))}
    </div>
  );
}

export default function Home() {
  const router = useRouter();
  const [tab, setTab] = useState('login');
  const [f, setF] = useState({ contact: '', surname: '', dob: '', code: '' });
  const [sent, setSent] = useState(false);
  const [msg, setMsg] = useState({ text: '', ok: false });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const say = (text, ok = false) => setMsg({ text, ok });
  const run = (fn) => async () => { try { say(''); await fn(); } catch (e) { say(e.message); } };

  useEffect(() => {
    if (location.search.includes('ended')) say('You were signed out because this account signed in on another device.');
  }, []);

  const signup = run(async () => { await api('signup', f); say('Account created. Sign in to continue.', true); setTab('login'); });
  const sendCode = run(async () => {
    const r = await api('request-code', { contact: f.contact });
    setSent(true);
    say(r.demoCode ? `Demo mode: your code is ${r.demoCode}` : r.emailed ? 'We emailed you a code.' : 'No email set up, so the code is in the server terminal.', true);
  });
  const verify = run(async () => { await api('verify-code', f); router.push('/dashboard'); });
  const biometric = run(async () => {
    const opts = await api('bio-login-options', { contact: f.contact });
    const response = await startAuthentication(opts);
    await api('bio-login-verify', { contact: f.contact, response });
    router.push('/dashboard');
  });

  return (
    <Shell>
      <h1>{tab === 'login' ? 'Welcome back' : 'Make your key'}</h1>
      <div className="tabs">
        <button className={tab === 'login' ? 'on' : ''} onClick={() => setTab('login')}>Sign in</button>
        <button className={tab === 'signup' ? 'on' : ''} onClick={() => setTab('signup')}>New account</button>
      </div>
      <label>Email or phone number</label>
      <input value={f.contact} onChange={set('contact')} placeholder="you@example.com" />
      {tab === 'signup' ? (<>
        <label>Surname</label><input value={f.surname} onChange={set('surname')} />
        <label>Date of birth</label><input type="date" value={f.dob} onChange={set('dob')} />
        <button onClick={signup}>Create account</button>
      </>) : (<>
        {sent && (<><label>Enter your 6-digit code</label>
          <Otp value={f.code} onChange={(code) => setF({ ...f, code })} />
          <button onClick={verify}>Sign in</button></>)}
        <button className={sent ? 'alt' : ''} onClick={sendCode}>{sent ? 'Send a new code' : 'Email me a code'}</button>
        <button className="alt" onClick={biometric}>Use Face ID or fingerprint</button>
      </>)}
      {msg.text && <p className={msg.ok ? 'msg ok' : 'msg'}>{msg.text}</p>}
    </Shell>
  );
}
