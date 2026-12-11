/** @jest-environment node */
import { parseAudioProbe } from '../main/audio-file-service';

describe('parseAudioProbe', () => {
	it('extracts duration, codec, sample rate, bitrate, and file size', () => {
		const result = parseAudioProbe(
			'/music/song.wav',
			4_000_000,
			[
				'Input #0, wav, from song.wav:',
				'  Duration: 00:02:05.25, bitrate: 1411 kb/s',
				'  Stream #0:0: Audio: pcm_s16le, 44100 Hz, stereo, s16, 1411 kb/s',
			].join('\n'),
		);

		expect(result).toEqual({
			path: '/music/song.wav',
			name: 'song.wav',
			durationSeconds: 125.25,
			sampleRate: 44100,
			bitrate: '1411 kb/s',
			codec: 'pcm_s16le',
			fileSizeBytes: 4_000_000,
		});
	});

	it('rejects probe output without an audio stream', () => {
		expect(() =>
			parseAudioProbe(
				'/music/video.mp4',
				100,
				'Input #0, mov, from video.mp4:',
			),
		).toThrow('FFmpeg did not find an audio stream.');
	});
});
