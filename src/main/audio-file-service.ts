import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { AudioTrack } from '../shared/audio-contract';

const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac']);

/** Converts FFmpeg probe output into the audio metadata shown in the wizard. */
export function parseAudioProbe(
	filePath: string,
	fileSizeBytes: number,
	output: string,
): AudioTrack {
	const audioLine = output.match(/Audio:\s*([^\n]+)/i)?.[1];
	if (!audioLine) throw new Error('FFmpeg did not find an audio stream.');
	const durationMatch = output.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
	const sampleRateMatch = audioLine.match(/(\d{4,6})\s*Hz/i);
	const bitrateMatch = audioLine.match(/(\d+\s*kb\/s)/i);

	return {
		path: filePath,
		name: path.basename(filePath),
		durationSeconds: durationMatch
			? Number(durationMatch[1]) * 3600 +
				Number(durationMatch[2]) * 60 +
				Number(durationMatch[3])
			: null,
		sampleRate: sampleRateMatch ? Number(sampleRateMatch[1]) : null,
		bitrate: bitrateMatch?.[1] ?? null,
		codec: audioLine.split(',')[0].trim(),
		fileSizeBytes,
	};
}

/** Inspects local audio files using the application's FFmpeg binary. */
export class AudioFileService {
	constructor(private readonly ffmpegPath: string) {}

	/** Validates and probes an audio file without exposing filesystem access to the renderer. */
	async inspect(filePath: string): Promise<AudioTrack> {
		const resolvedPath = path.resolve(filePath);
		const extension = path.extname(resolvedPath).slice(1).toLowerCase();
		if (!AUDIO_EXTENSIONS.has(extension)) {
			throw new Error(
				'Choose an audio file (.mp3, .wav, .flac, .ogg, .m4a, .aac).',
			);
		}
		const fileInfo = fs.statSync(resolvedPath);
		if (!fileInfo.isFile())
			throw new Error('The selected path is not a file.');

		return new Promise((resolve, reject) => {
			const child = spawn(
				this.ffmpegPath,
				['-hide_banner', '-i', resolvedPath],
				{ stdio: ['ignore', 'pipe', 'pipe'] },
			);
			let output = '';
			const collect = (chunk: Buffer) => {
				output = `${output}${chunk.toString()}`.slice(-256_000);
			};
			child.stdout.on('data', collect);
			child.stderr.on('data', collect);
			child.once('error', reject);
			child.once('close', () => {
				try {
					resolve(
						parseAudioProbe(resolvedPath, fileInfo.size, output),
					);
				} catch (error) {
					reject(error);
				}
			});
		});
	}
}
