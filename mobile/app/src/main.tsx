import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SplashScreen } from "@capacitor/splash-screen";
import App from "./App";
import Crash, { watchCrashes } from "./Crash";
import "./styles.css";

watchCrashes();
createRoot(document.getElementById("root")!).render(<StrictMode><Crash><App /></Crash></StrictMode>);
void SplashScreen.hide().catch(() => null);
