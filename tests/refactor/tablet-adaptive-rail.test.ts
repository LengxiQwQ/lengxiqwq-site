import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveTabletRailMode } from "../../src/components/home-themes/macaron/tabletAdaptiveRail";

describe("Tablet Adaptive Dual-Rail Layout Decision", () => {
	it("returns null outside tablet viewport or non-three-col macaron layouts", () => {
		assert.equal(
			resolveTabletRailMode({
				isTabletViewport: false,
				isMacaronThreeCol: true,
				mainHeight: 5000,
				leftRailHeight: 1200,
				estimatedRightSingleColHeight: 1800,
				gridGapPx: 20,
				currentMode: null,
			}),
			null,
		);
		assert.equal(
			resolveTabletRailMode({
				isTabletViewport: true,
				isMacaronThreeCol: false,
				mainHeight: 5000,
				leftRailHeight: 1200,
				estimatedRightSingleColHeight: 1800,
				gridGapPx: 20,
				currentMode: null,
			}),
			null,
		);
	});

	it("places right rail at bottom on short content pages (e.g. home / short subpages)", () => {
		const mode = resolveTabletRailMode({
			isTabletViewport: true,
			isMacaronThreeCol: true,
			mainHeight: 2100,
			leftRailHeight: 1200,
			estimatedRightSingleColHeight: 1800,
			gridGapPx: 20,
			currentMode: null,
		});
		assert.equal(mode, "bottom");
	});

	it("stacks both rails on the left when main content exceeds combined rail height + margin", () => {
		const mode = resolveTabletRailMode({
			isTabletViewport: true,
			isMacaronThreeCol: true,
			mainHeight: 4200,
			leftRailHeight: 1200,
			estimatedRightSingleColHeight: 1800,
			gridGapPx: 20,
			currentMode: "bottom",
		});
		assert.equal(mode, "stack-left");
	});

	it("maintains hysteresis deadband around boundary to prevent oscillation", () => {
		// combined = 1200 + 20 + 1800 = 3020; enter >= 3100, exit < 2900
		assert.equal(
			resolveTabletRailMode({
				isTabletViewport: true,
				isMacaronThreeCol: true,
				mainHeight: 3000,
				leftRailHeight: 1200,
				estimatedRightSingleColHeight: 1800,
				gridGapPx: 20,
				currentMode: "bottom",
			}),
			"bottom",
		);
		assert.equal(
			resolveTabletRailMode({
				isTabletViewport: true,
				isMacaronThreeCol: true,
				mainHeight: 3000,
				leftRailHeight: 1200,
				estimatedRightSingleColHeight: 1800,
				gridGapPx: 20,
				currentMode: "stack-left",
			}),
			"stack-left",
		);
		assert.equal(
			resolveTabletRailMode({
				isTabletViewport: true,
				isMacaronThreeCol: true,
				mainHeight: 2800,
				leftRailHeight: 1200,
				estimatedRightSingleColHeight: 1800,
				gridGapPx: 20,
				currentMode: "stack-left",
			}),
			"bottom",
		);
	});
});
