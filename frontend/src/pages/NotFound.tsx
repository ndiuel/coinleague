import { Link } from "react-router-dom";
import { Compass, Home, Trophy } from "lucide-react";
import { Button } from "../components/ui";

export function NotFound() {
  return (
    <div className="shell flex min-h-[70vh] flex-col items-center justify-center py-16 text-center">
      <p className="mono text-6xl font-bold text-line">404</p>
      <h1 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">Outside the playing field</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
        That page doesn't exist, or the league was removed. The market is still open though.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link to="/"><Button icon={<Home className="h-4 w-4" />}>Home</Button></Link>
        <Link to="/leagues"><Button variant="outline" icon={<Compass className="h-4 w-4" />}>Browse leagues</Button></Link>
        <Link to="/leaderboard"><Button variant="ghost" icon={<Trophy className="h-4 w-4" />}>Leaderboard</Button></Link>
      </div>
    </div>
  );
}
