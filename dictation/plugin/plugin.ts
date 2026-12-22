import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names (`local.dictation.<short>`). */
export const dictationPlugin = plugin("local.dictation");

/** Where the page loads its audio thread's script from (`capture.worklet.js`). */
export const CAPTURE_PATH = dictationPlugin.route("capture.js");
