import { createRoot } from "react-dom/client";
import HomePage from "./pages/HomePage";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <HomePage onNavigate={() => {}} onLogout={() => {}} />,
);
