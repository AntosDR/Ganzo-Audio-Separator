import {
	contextBridge,
	ipcRenderer,
	webUtils,
	type IpcRendererEvent,
} from 'electron';
import type {
	AudioBackendEvent,
	AudioProcessRequest,
	AudioTrack,
	ModelStorage,
} from '../shared/audio-contract';

/** Narrow renderer API exposed through Electron's isolated context bridge. */
const audioApi = {
	selectAudio(): Promise<AudioTrack | null> {
		return ipcRenderer.invoke('audio:select');
	},
	inspectDroppedAudio(file: File): Promise<AudioTrack> {
		return ipcRenderer.invoke(
			'audio:inspect-drop',
			webUtils.getPathForFile(file),
		);
	},
	fetchYouTube(url: string): Promise<AudioTrack> {
		return ipcRenderer.invoke('audio:youtube-fetch', url);
	},
	chooseOutput(): Promise<string | null> {
		return ipcRenderer.invoke('audio:choose-output');
	},
	getModels(): Promise<ModelStorage> {
		return ipcRenderer.invoke('audio:models');
	},
	downloadModel(modelId: string, requestId: string): Promise<unknown> {
		return ipcRenderer.invoke('audio:download-model', {
			modelId,
			requestId,
		});
	},
	cancelModelDownload(requestId: string): Promise<{ cancelled: boolean }> {
		return ipcRenderer.invoke('audio:cancel-model-download', requestId);
	},
	clearModels(): Promise<ModelStorage> {
		return ipcRenderer.invoke('audio:clear-models');
	},
	process(request: AudioProcessRequest): Promise<{ outputs: string[] }> {
		return ipcRenderer.invoke('audio:process', request);
	},
	revealOutput(outputPath: string): Promise<void> {
		return ipcRenderer.invoke('audio:reveal-output', outputPath);
	},
	openOutputFile(outputPath: string): Promise<void> {
		return ipcRenderer.invoke('audio:open-output-file', outputPath);
	},
	onBackendEvent(listener: (event: AudioBackendEvent) => void): () => void {
		const subscription = (
			_event: IpcRendererEvent,
			value: AudioBackendEvent,
		) => listener(value);
		ipcRenderer.on('audio:backend-event', subscription);
		return () =>
			ipcRenderer.removeListener('audio:backend-event', subscription);
	},
};

contextBridge.exposeInMainWorld('audioApi', audioApi);

/** Type of the renderer API exposed by the preload context bridge. */
export type AudioApi = typeof audioApi;
