import "./directory.css";

export default function AccessDenied({ message }: { message: string }) {
  return (
    <div className="af-denied" role="alert">
      <p className="af-denied-code">403</p>
      <h1>Access denied</h1>
      <p>{message}</p>
    </div>
  );
}
