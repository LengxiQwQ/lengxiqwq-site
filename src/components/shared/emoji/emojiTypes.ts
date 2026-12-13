export type StickerCategory = "qq" | "emoji" | "sticker";

export interface StickerItem {
	code: string;
	name: string;
	url: string;
	category: StickerCategory;
	lottie?: string;
}

export interface StickerPack {
	id: string;
	name: string;
	iconUrl: string;
	category: StickerCategory;
	items: StickerItem[];
}

export type EmojiSelection =
	| { kind: "emoji" | "kaomoji"; code: string; name: string }
	| { kind: "image"; category: StickerCategory; code: string; name: string; url: string };
