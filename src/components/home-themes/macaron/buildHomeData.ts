import type { HomePageData } from "../contract";
import { buildMacaronShellData } from "./buildShellData";
import type { MacaronHomeData, MacaronShellData } from "./types";

export type { HomePageData, MacaronHomeData, MacaronShellData };

/**
 * 构建首页所需的完整手账数据：直接复用 `buildMacaronShellData()`（生产构建自动进程内缓存），
 * 仅附带当前分页 `initialPage`。
 */
export async function buildMacaronHomeData(
	initialPage = 1,
): Promise<MacaronHomeData> {
	const shellData = await buildMacaronShellData();
	return {
		...shellData,
		initialPage,
	};
}
