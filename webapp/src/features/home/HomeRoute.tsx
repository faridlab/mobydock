import { homeScreen } from "@/shell/home";
import { AppsHomePage } from "./AppsHomePage";

/** The screen at `/`: the product's own (`setHomeScreen`), else one card per app. */
export function HomeRoute() {
  const Home = homeScreen() ?? AppsHomePage;
  return <Home />;
}
