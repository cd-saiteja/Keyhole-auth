'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { startRegistration } from '@simplewebauthn/browser';
import { api } from '../../lib/api';
import Shell from '../../components/Shell';

export default function Dashboard() {
  const router = useRouter();
  const [me, setMe] = useState(null);
  const [msg, setMsg] = useState('');

  const refresh = () => api('me').then(setMe).catch(() => router.replace('/?ended=1'));
  // Poll so an older device is signed out soon after a new device signs in.
  useEffect(() => { refresh(); const t = setInterval(refresh, 5000); return () => clearInterval(t); }, []);

  async function enableBio() {
    try {
      const opts = await api('bio-reg-options');
      const response = await startRegistration(opts);
      await api('bio-reg-verify', { response });
      setMsg('Face ID or fingerprint is now on.'); refresh();
    } catch (e) { setMsg(e.message); }
  }
  async function logout() { await api('logout'); router.replace('/'); }

  async function removeBio() {
    if (!confirm('Remove Face ID / fingerprint sign-in from this account?')) return;
    await api('remove-bio'); setMsg('Face ID or fingerprint sign-in removed.'); refresh();
  }

  if (!me) return <Shell>Loading…</Shell>;
  return (
    <Shell>
      <h1>Hi, {me.surname}</h1>
      <div className="card">
        <b>{me.activity[0]?.device}</b>
        This is your one active device. Signing in elsewhere will end this session.
      </div>
      <p>Account: {me.contact}<br />Date of birth: {me.dob}</p>
      <h2 style={{ fontSize: 18, margin: '24px 0 10px' }}>Sign-in history</h2>
      <ul className="log">
        {me.activity.map((a) => (
          <li key={a.t}><div>{a.device}<br /><span>{a.method}</span></div><span>{new Date(a.t).toLocaleString()}</span></li>
        ))}
      </ul>
      {me.biometrics ? <><p className="msg ok">Face ID or fingerprint is on for this account.</p>
          <button className="alt" onClick={removeBio}>Remove Face ID or fingerprint</button></>
        : <button onClick={enableBio}>Turn on Face ID or fingerprint</button>}
      <button className="alt" onClick={logout}>Sign out</button>
      {msg && <p className="msg">{msg}</p>}
    </Shell>
  );
}
