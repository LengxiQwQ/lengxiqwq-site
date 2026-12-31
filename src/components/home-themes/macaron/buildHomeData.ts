import type { HomePageData } from "../contract";
import type { MacaronHomeData, MacaronShellData } from "./types";

export { buildSiteHomeData as buildMacaronHomeData } from "@/services/siteData";
export type { HomePageData, MacaronHomeData, MacaronShellData };
