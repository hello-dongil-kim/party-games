import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import { games } from "./games/registry";
import { Home } from "./pages/Home";
import { Guest } from "./pages/Guest";
import { Host } from "./pages/Host";
import { HostGate } from "./pages/HostGate";

// Few route shapes, so no router library: "/", "/{slug}", and behind the PIN "/host", "/host/{slug}".
function App() {
  const [a, b] = location.pathname.split("/").filter(Boolean);
  const find = (slug?: string) => games.find((g) => g.slug === slug);
  if (a === "host") {
    const game = find(b);
    return <HostGate>{game?.realtime ? <Host game={game} /> : <Home host />}</HostGate>;
  }
  const game = find(a);
  return game ? <Guest game={game} /> : <Home />;
}

// The old host address ("/{slug}/host"): send bookmarks to the new one, once, before anything is drawn.
const old = location.pathname.match(/^\/([a-z0-9-]+)\/host\/?$/);
if (old && games.some((g) => g.slug === old[1] && g.realtime)) location.replace(`/host/${old[1]}`);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
