export default function Shell({ children }) {
  return (
    <div className="shell">
      <aside className="brand">
        <h2 className="mark">Keyhole</h2>
        <p className="lead">One person, one key, one device at a time.</p>
        <ul>
          <li>Codes last 5 minutes and work once.</li>
          <li>Your face or fingerprint never leaves your device.</li>
          <li>Signing in somewhere new signs out the old place.</li>
        </ul>
      </aside>
      <main className="panel">{children}</main>
    </div>
  );
}
