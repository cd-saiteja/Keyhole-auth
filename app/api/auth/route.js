import { NextResponse } from 'next/server';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { load, save } from '../../../lib/db';

export const dynamic = 'force-dynamic';
const norm = (c) => String(c || '').trim().toLowerCase().replace(/\s/g, '');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const b64u = (buf) => Buffer.from(buf).toString('base64url');

function currentUser(req, db) {
  const sid = req.cookies.get('sid')?.value;
  const uid = sid && db.sessions[sid];
  const user = uid && db.users[uid];
  // Valid only if this cookie is the user's ONE active session.
  return user && user.activeSession === sid ? user : null;
}

// Single active device: a new login replaces (and so logs out) the old session.
function describe(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const o = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown OS';
  return `${b} on ${o}`;
}

function startSession(db, user, res, req, method) {
  if (user.activeSession) delete db.sessions[user.activeSession];
  user.activity = [{ t: Date.now(), method, device: describe(req.headers.get('user-agent') || '') }, ...(user.activity || [])].slice(0, 8);
  const sid = crypto.randomBytes(24).toString('hex');
  user.activeSession = sid;
  db.sessions[sid] = user.id;
  res.cookies.set('sid', sid, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 604800 });
}

async function sendCode(contact, code) {
  if (contact.includes('@') && process.env.SMTP_HOST) {
    const t = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    await t.sendMail({ from: process.env.SMTP_USER, to: contact,
      subject: 'Your login code', text: `Your 6-digit login code is ${code}. It expires in 5 minutes.` });
    return true;
  }
  console.log(`\n>>> LOGIN CODE for ${contact}: ${code}\n`);
  return false;
}

export async function POST(req) {
  try {
    const body = await req.json();
    const ORIGIN = process.env.ORIGIN || req.headers.get('origin') || `https://${req.headers.get('host')}`;
    const RP_ID = process.env.RP_ID || new URL(ORIGIN).hostname;
    const db = await load();
    const out = NextResponse.json({ ok: true });
    const fail = (error, status = 400) => NextResponse.json({ error }, { status });
    const contact = norm(body.contact);
    const user = Object.values(db.users).find((u) => u.contact === contact);

    switch (body.action) {
      case 'signup': {
        const isEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact);
        const isPhone = /^\+?\d{10,14}$/.test(contact);
        if (!isEmail && !isPhone) return fail('Enter a valid email or phone number.');
        if (!body.surname?.trim() || !body.dob) return fail('Surname and date of birth are required.');
        if (user) return fail('This account already exists. Please log in.', 409);
        const id = crypto.randomUUID();
        db.users[id] = { id, contact, surname: body.surname.trim(), dob: body.dob, credentials: [], activeSession: null };
        await save(db);
        return out;
      }
      case 'request-code': {
        if (!user) return fail('No account found. Sign up first.', 404);
        if (db.codes[contact]?.sent > Date.now() - 30000) return fail('Please wait 30 seconds before requesting another code.');
        const code = String(crypto.randomInt(100000, 1000000));
        db.codes[contact] = { hash: sha(code), exp: Date.now() + 300000, tries: 0, sent: Date.now() };
        await save(db);
        const emailed = await sendCode(contact, code);
        return NextResponse.json({ ok: true, emailed, demoCode: process.env.DEMO_MODE === 'true' ? code : undefined });
      }
      case 'verify-code': {
        const c = db.codes[contact];
        if (!user || !c || c.exp < Date.now()) return fail('Code expired. Request a new one.');
        if (c.tries >= 5) return fail('Too many attempts. Request a new code.');
        c.tries++;
        if (c.hash !== sha(String(body.code).trim())) { await save(db); return fail('Wrong code.'); }
        if (user.activeSession && !body.takeOver) {
          await save(db);
          return NextResponse.json({ conflict: user.activity?.[0]?.device || 'another device' });
        }
        delete db.codes[contact];
        startSession(db, user, out, req, '6-digit code'); await save(db);
        return out;
      }
      case 'bio-reg-options': {
        const u = currentUser(req, db); if (!u) return fail('Not logged in.', 401);
        const opts = await generateRegistrationOptions({
          rpName: 'Keyhole', rpID: RP_ID, userID: u.id, userName: u.contact, attestationType: 'none',
          authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        });
        db.challenges[u.id] = opts.challenge; await save(db);
        return NextResponse.json(opts);
      }
      case 'bio-reg-verify': {
        const u = currentUser(req, db); if (!u) return fail('Not logged in.', 401);
        const v = await verifyRegistrationResponse({
          response: body.response, expectedChallenge: db.challenges[u.id],
          expectedOrigin: ORIGIN, expectedRPID: RP_ID, requireUserVerification: true,
        });
        if (!v.verified) return fail('Biometric setup failed.');
        const { credentialID, credentialPublicKey, counter } = v.registrationInfo;
        u.credentials.push({ id: b64u(credentialID), publicKey: Buffer.from(credentialPublicKey).toString('base64'), counter });
        delete db.challenges[u.id]; await save(db);
        return out;
      }
      case 'bio-login-options': {
        if (!user || !user.credentials.length) return fail('No biometrics set up for this account. Log in with a code first.');
        if (user.activeSession && !body.takeOver) return NextResponse.json({ conflict: user.activity?.[0]?.device || 'another device' });
        const opts = await generateAuthenticationOptions({
          rpID: RP_ID, userVerification: 'required',
          allowCredentials: user.credentials.map((c) => ({ id: Buffer.from(c.id, 'base64url'), type: 'public-key' })),
        });
        db.challenges[user.id] = opts.challenge; await save(db);
        return NextResponse.json(opts);
      }
      case 'bio-login-verify': {
        const cred = user?.credentials.find((c) => c.id === body.response?.id);
        if (!cred) return fail('Unknown device.');
        const v = await verifyAuthenticationResponse({
          response: body.response, expectedChallenge: db.challenges[user.id],
          expectedOrigin: ORIGIN, expectedRPID: RP_ID, requireUserVerification: true,
          authenticator: { credentialID: Buffer.from(cred.id, 'base64url'),
            credentialPublicKey: Buffer.from(cred.publicKey, 'base64'), counter: cred.counter },
        });
        if (!v.verified) return fail('Biometric check failed.');
        cred.counter = v.authenticationInfo.newCounter;
        delete db.challenges[user.id];
        startSession(db, user, out, req, 'Face ID / fingerprint'); await save(db);
        return out;
      }
      case 'me': {
        const u = currentUser(req, db); if (!u) return fail('Session ended.', 401);
        return NextResponse.json({ contact: u.contact, surname: u.surname, dob: u.dob, biometrics: u.credentials.length > 0, activity: u.activity || [] });
      }
      case 'remove-bio': {
        const u = currentUser(req, db); if (!u) return fail('Not logged in.', 401);
        u.credentials = []; await save(db);
        return out;
      }
      case 'logout': {
        const u = currentUser(req, db);
        if (u) { delete db.sessions[u.activeSession]; u.activeSession = null; await save(db); }
        out.cookies.delete('sid');
        return out;
      }
      default: return fail('Unknown action.');
    }
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: e.message || 'Server error' }, { status: 400 });
  }
}
