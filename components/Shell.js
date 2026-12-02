export default function Shell({ children }) {
  return (
    <div className="shell">
      <aside className="brand">
        <h2 className="mark">Keyhole</h2>
      </aside>
      <main className="panel">{children}</main>
    </div>
  );
}
