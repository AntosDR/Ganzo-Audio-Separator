const { test, expect } = require('playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');
const { launchGanzo } = require('./support/electron-app.cjs');
const {
	getModelDirectory,
	hasModelFiles,
} = require('./support/model-cache.cjs');

const fixturesDirectory = path.join(__dirname, 'support');
const modelDirectory = getModelDirectory();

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

		const trackOutputDirectory = path.join(
			ganzo.outputDirectory,
			path.parse(audioFile).name,
		);
		const files = await fs.readdir(trackOutputDirectory);
		const lyrics = transcribeLyrics
			? await fs.readFile(
					path.join(
						trackOutputDirectory,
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
		!hasModelFiles(modelDirectory, 'separation-fast'),
		'Run the suite with npm run test:e2e to prepare the required model cache.',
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
		!(
			hasModelFiles(modelDirectory, 'separation-fast') &&
			hasModelFiles(modelDirectory, 'whisper-small')
		),
		'Run the suite with npm run test:e2e to prepare the required model cache.',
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
