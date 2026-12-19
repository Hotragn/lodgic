import { Link } from "react-router-dom";
import { TopBar } from "../components/TopBar";

export function NotFound({ message = "This page doesn't exist." }: { message?: string }) {
  return (
    <>
      <TopBar />
      <main className="column center-msg">
        <h1>{message}</h1>
        <p>
          <Link to="/">Start a new search</Link>
        </p>
      </main>
    </>
  );
}
