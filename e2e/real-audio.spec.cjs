const { test, expect } = require('playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');
const { launchGanzo } = require('./support/electron-app.cjs');

const fixturesDirectory = path.join(__dirname, 'support');
const modelDirectory = process.env.GANZO_E2E_MODEL_DIR;

async function hasRequiredModels({ lyrics = false } = {}) {
	if (!modelDirectory) return false;
	const requiredFiles = [
		'htdemucs.yaml',
		'955717e8-8726e21a.th',
		...(lyrics
			? [
					path.join('whisper', 'small', 'config.json'),
					path.join('whisper', 'small', 'model.bin'),
					path.join('whisper', 'small', 'tokenizer.json'),
					path.join('whisper', 'small', 'vocabulary.txt'),
				]
			: []),
	];
	return Promise.all(
		requiredFiles.map((file) =>
			fs
				.access(path.join(modelDirectory, file))
				.then(() => true)
				.catch(() => false),
		),
	).then((results) => results.every(Boolean));
}

async function processFixture({ audioFile, mode, transcribeLyrics = false }) {
	const ganzo = await launchGanzo({
		fixturePath: path.join(fixturesDirectory, audioFile),
		modelDirectory,
	});
	try {
		await ganzo.page.getByRole('button', { name: 'Choose audio' }).click();
		await expect(
			ganzo.page.getByRole('heading', { name: audioFile }),
		).toBeVisible();
		await ganzo.page
			.getByRole('button', { name: 'Use this audio' })
			.click();

		const modeCard = ganzo.page
			.getByRole('heading', {
				name: mode === 'drumless' ? 'Drumless' : 'Karaoke / Acapella',
			})
			.locator('..');
		await modeCard.getByRole('button', { name: 'Choose' }).click();
		await expect(
			ganzo.page.getByRole('heading', { name: '3. Musician tools' }),
		).toBeVisible();
		if (transcribeLyrics) {
			const lyricsCheckbox = ganzo.page.getByRole('checkbox', {
				name: 'Transcribe isolated vocals',
			});
			await lyricsCheckbox.click();
			await expect(lyricsCheckbox).toBeChecked();
		}
		await ganzo.page.getByRole('button', { name: 'Continue' }).click();
		await expect(
			ganzo.page.getByRole('heading', {
				name: '4. Configure and export',
			}),
		).toBeVisible();
		await ganzo.page
			.getByRole('button', { name: 'Choose output folder' })
			.click();
		await ganzo.page.getByRole('button', { name: 'START' }).click();
		await ganzo.page.waitForFunction(
			() =>
				Array.from(
					document.querySelectorAll('.success h3, [role="alert"]'),
				).some((element) => element.offsetParent !== null),
			null,
			{ timeout: 600_000 },
		);
		const error = ganzo.page.getByRole('alert');
		if (await error.count()) {
			throw new Error(
				`Audio processing failed: ${await error.last().innerText()}`,
			);
		}
		await expect(
			ganzo.page.getByRole('heading', { name: 'Export complete' }),
		).toBeVisible({ timeout: 600_000 });

		const files = await fs.readdir(ganzo.outputDirectory);
		const lyrics = transcribeLyrics
			? await fs.readFile(
					path.join(
						ganzo.outputDirectory,
						`${path.parse(audioFile).name}-lyrics.txt`,
					),
					'utf8',
				)
			: null;
		return { files, lyrics };
	} finally {
		await ganzo.close();
	}
}

test('separates the real music fixture into drum and no-drum stems', async () => {
	test.skip(
		!(await hasRequiredModels()),
		'Set GANZO_E2E_MODEL_DIR to a cache containing the htdemucs model to run real-audio E2E tests.',
	);
	test.setTimeout(600_000);
	const { files } = await processFixture({
		audioFile: 'test-music.mp3',
		mode: 'drumless',
	});
	expect(files).toEqual(
		expect.arrayContaining([
			'test-music-drums.wav',
			'test-music-no_drums.wav',
		]),
	);
});

test('transcribes vocals from the real voice fixture', async () => {
	test.skip(
		!(await hasRequiredModels({ lyrics: true })),
		'Set GANZO_E2E_MODEL_DIR to a cache containing htdemucs and Whisper small models to run real-audio E2E tests.',
	);
	test.setTimeout(600_000);
	const { files, lyrics } = await processFixture({
		audioFile: 'test-voice.mp3',
		mode: 'karaoke',
		transcribeLyrics: true,
	});
	expect(files).toEqual(
		expect.arrayContaining([
			'test-voice-vocals.wav',
			'test-voice-instrumental.wav',
			'test-voice-lyrics.txt',
		]),
	);
	expect(lyrics.trim().length).toBeGreaterThan(0);
});
