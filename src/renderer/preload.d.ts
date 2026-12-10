import type { AudioApi } from '../main/preload';

declare global {
	interface Window {
		audioApi: AudioApi;
	}
}

export {};
