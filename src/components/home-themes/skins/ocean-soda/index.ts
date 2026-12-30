import type { ThemeSkinId, ThemeSkinModule } from "../../registry";

const skinModule: ThemeSkinModule = {
	skinId: "ocean-soda",
	legacyVariantAttr: "ocean-soda",
};

export default skinModule;
export const skinId: ThemeSkinId = skinModule.skinId;
export const legacyVariantAttr: string | undefined =
	skinModule.legacyVariantAttr;
