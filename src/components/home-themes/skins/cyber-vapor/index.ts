import type { ThemeSkinId, ThemeSkinModule } from "../../registry";

const skinModule: ThemeSkinModule = {
	skinId: "cyber-vapor",
	legacyVariantAttr: "cyber-vapor",
};

export default skinModule;
export const skinId: ThemeSkinId = skinModule.skinId;
export const legacyVariantAttr: string | undefined =
	skinModule.legacyVariantAttr;
