import { obj } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { macStudioPlugin } from "./plugin.ts";

export const MAC_STUDIO_PROVIDER = "mac-studio" as ProviderTypeId;
export const MAC_STUDIO_NAME = "Mac Studio";

export const MacStudioModels = macStudioPlugin.thing("models", {
	implements: ModelProvider,
	version: 1,
	seed: { name: MAC_STUDIO_NAME, input: {} },
	ticks: {},
	input: obj({}),
});
