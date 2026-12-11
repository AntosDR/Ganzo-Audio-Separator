/** Audio file metadata displayed by the source-selection stage. */
export type AudioTrack = {
	path: string;
	name: string;
	durationSeconds: number | null;
	sampleRate: number | null;
	bitrate: string | null;
	codec: string | null;
	fileSizeBytes: number;
	thumbnailUrl?: string | null;
};

/** Requested processing configuration passed through the isolated preload API. */
export type AudioProcessRequest = {
	inputPath: string;
	outputDir: string;
	mode: 'drumless' | 'guitarless' | 'bassless' | 'karaoke' | 'full';
	profile: 'fast' | 'precision';
	outputFormat: 'wav24' | 'flac' | 'mp3';
	clickEnabled: boolean;
	clickMode: 'fixed' | 'dynamic';
	clickRouting: 'separate' | 'mix';
	lyricsEnabled: boolean;
	lyricsFormat: 'txt' | 'lrc';
	lyricsLanguage: string | null;
	useGpu: boolean;
};

/** Model inventory item returned by the sidecar's storage manager. */
export type AudioModel = {
	id: string;
	name: string;
	sizeBytes: number;
	expectedBytes: number;
	installed: boolean;
};

/** Model cache usage and the model inventory. */
export type ModelStorage = {
	directory: string;
	models: AudioModel[];
	totalBytes: number;
};

/** Progress event forwarded from the Python sidecar. */
export type AudioBackendEvent = {
	type: 'progress' | 'model-download' | 'error';
	jobId?: string;
	requestId?: string;
	modelId?: string;
	stage?: string;
	status?: string;
	percent?: number | null;
	message?: string;
};
