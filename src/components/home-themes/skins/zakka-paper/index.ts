import type { ThemeSkinId, ThemeSkinModule } from "../../registry";

const skinModule: ThemeSkinModule = {
	skinId: "zakka-paper",
	legacyVariantAttr: "v01",
};

export default skinModule;
export const skinId: ThemeSkinId = skinModule.skinId;
export const legacyVariantAttr: string | undefined =
	skinModule.legacyVariantAttr;
