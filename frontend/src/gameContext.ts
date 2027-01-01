/** The loaded run's game, for links, icons and windows too deep to be handed the run. Three Houses with none loaded. */
import { createContext, useContext } from "react";
import { GAME_FEATURES, type GameFeatures } from "./games";

export const GameFeaturesContext = createContext<GameFeatures>(GAME_FEATURES.fe3h);
export const useGameFeatures = () => useContext(GameFeaturesContext);
