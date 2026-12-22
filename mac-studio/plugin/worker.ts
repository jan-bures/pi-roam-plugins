import { defineFacet, type Provider } from "@earendil-works/pi-roam/v1";
import { openAICompletionsApi, type ProviderStreams } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { MAC_STUDIO_NAME, MAC_STUDIO_PROVIDER, MacStudioModels } from "./contract.ts";

let streams: ProviderStreams | undefined;

function getStreams(): ProviderStreams {
	if (streams === undefined) streams = openAICompletionsApi();
	return streams;
}

const macStudioProvider: Provider = {
	id: MAC_STUDIO_PROVIDER,
	name: MAC_STUDIO_NAME,
	auth: { apiKey: { name: "API key", resolve: async () => undefined } },
	chatApis: ["openai-completions"],
	getModels: () => [],
	stream: (model, context, options) => getStreams().stream(model, context, options),
	streamSimple: (model, context, options) => getStreams().streamSimple(model, context, options),
};

export default defineFacet((_host, self) => {
	thingHarness(self, MacStudioModels);
	self.contribute(ModelProviderCode, [
		{
			kind: MacStudioModels.name,
			load: async () => macStudioProvider,
		},
	]);
});
