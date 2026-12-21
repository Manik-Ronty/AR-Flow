"use client";

export default function EmailTrackerError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div style={{ padding: 24, fontFamily: "system-ui" }}>
      <h2 style={{ margin: "0 0 8px" }}>Could not load the email tracker</h2>
      <p style={{ margin: "0 0 12px", opacity: 0.7 }}>{error.message || "The database did not respond."}</p>
      <button onClick={() => retry()}>Try again</button>
    </div>
  );
}
